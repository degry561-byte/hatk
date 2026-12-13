import { PgDialect, getTableConfig, PgTable, PgColumn } from 'drizzle-orm/pg-core';
import { is, SQL } from 'drizzle-orm';
import {
  readTableDirect,
  withTableLock,
  writeTableDirect,
  type TableName,
} from '../storage/engine.ts';
import * as schema from './schema.ts';

const dialect = new PgDialect();

interface TableMeta {
  tableObj: PgTable;
  sqlName: string;
  jsonName: TableName;
  colSqlToProp: Record<string, string>;
  colDefaults: Record<string, any>;
  uniqueGroups: string[][];
}

const tableMetaByObj = new Map<any, TableMeta>();
const tableMetaBySqlName = new Map<string, TableMeta>();

function initSchemaRegistry() {
  if (tableMetaByObj.size > 0) return;

  for (const [exportKey, val] of Object.entries(schema)) {
    if (!val || typeof val !== 'object' || !(val instanceof PgTable)) continue;
    const cfg = getTableConfig(val);
    const sqlName = cfg.name;

    let jsonName: TableName = sqlName as TableName;
    if (exportKey === 'userPreferences' || sqlName === 'user_preferences') {
      jsonName = 'settings';
    } else if (exportKey === 'postReactions' || sqlName === 'post_reactions') {
      jsonName = 'likes';
    }

    const colSqlToProp: Record<string, string> = {};
    const colDefaults: Record<string, any> = {};
    const uniqueGroups: string[][] = [];

    for (const [propKey, propVal] of Object.entries(val)) {
      if (propVal && typeof propVal === 'object' && 'name' in propVal) {
        const col = propVal as PgColumn;
        colSqlToProp[col.name] = propKey;
        if (col.hasDefault && col.default !== undefined && !is(col.default, SQL)) {
          colDefaults[propKey] = Array.isArray(col.default)
            ? [...col.default]
            : typeof col.default === 'object' && col.default !== null
            ? { ...col.default }
            : col.default;
        }
        if (col.isUnique) {
          uniqueGroups.push([propKey]);
        }
      }
    }

    for (const idx of cfg.indexes) {
      if (idx.config.unique) {
        const cols = idx.config.columns
          .map((c: any) => (c && c.name ? colSqlToProp[c.name] : null))
          .filter(Boolean) as string[];
        if (cols.length > 0) {
          uniqueGroups.push(cols);
        }
      }
    }

    const meta: TableMeta = {
      tableObj: val,
      sqlName,
      jsonName,
      colSqlToProp,
      colDefaults,
      uniqueGroups,
    };

    tableMetaByObj.set(val, meta);
    tableMetaBySqlName.set(sqlName, meta);
  }
}

function getTableMeta(tableObj: any): TableMeta {
  initSchemaRegistry();
  const meta = tableMetaByObj.get(tableObj);
  if (!meta) {
    throw new Error(`Unknown table passed to JSON DB adapter`);
  }
  return meta;
}

// ==================== SQL TOKENIZER & EVALUATOR ====================

type Token =
  | { type: 'ident'; table?: string; col: string }
  | { type: 'param'; index: number }
  | { type: 'number'; value: number }
  | { type: 'string'; value: string }
  | { type: 'bool'; value: boolean }
  | { type: 'null' }
  | { type: 'op'; value: string }
  | { type: 'kw'; value: string };

function tokenizeSql(sqlStr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = sqlStr.length;

  while (i < len) {
    const ch = sqlStr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Quoted identifier: "table"."col" or "col"
    if (ch === '"') {
      const readQuoted = () => {
        i++; // skip opening "
        let s = '';
        while (i < len) {
          if (sqlStr[i] === '"' && sqlStr[i + 1] === '"') {
            s += '"';
            i += 2;
          } else if (sqlStr[i] === '"') {
            i++;
            break;
          } else {
            s += sqlStr[i++];
          }
        }
        return s;
      };
      const first = readQuoted();
      if (sqlStr[i] === '.' && sqlStr[i + 1] === '"') {
        i++; // skip .
        const second = readQuoted();
        tokens.push({ type: 'ident', table: first, col: second });
      } else {
        tokens.push({ type: 'ident', col: first });
      }
      continue;
    }

    // Single-quoted string literal
    if (ch === "'") {
      i++;
      let s = '';
      while (i < len) {
        if (sqlStr[i] === "'" && sqlStr[i + 1] === "'") {
          s += "'";
          i += 2;
        } else if (sqlStr[i] === "'") {
          i++;
          break;
        } else {
          s += sqlStr[i++];
        }
      }
      tokens.push({ type: 'string', value: s });
      continue;
    }

    // Parameter $1, $2...
    if (ch === '$' && /\d/.test(sqlStr[i + 1] || '')) {
      i++;
      let numStr = '';
      while (i < len && /\d/.test(sqlStr[i])) {
        numStr += sqlStr[i++];
      }
      tokens.push({ type: 'param', index: Number(numStr) - 1 });
      continue;
    }

    // Number literal
    if (/\d/.test(ch) || (ch === '-' && /\d/.test(sqlStr[i + 1] || ''))) {
      let numStr = sqlStr[i++];
      while (i < len && /[\d.]/.test(sqlStr[i])) {
        numStr += sqlStr[i++];
      }
      tokens.push({ type: 'number', value: Number(numStr) });
      continue;
    }

    // Two-char operators
    const two = sqlStr.slice(i, i + 2);
    if (two === '<>' || two === '!=' || two === '<=' || two === '>=') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }

    if ('()=,<>+-'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    // Word / keyword
    if (/[a-zA-Z_]/.test(ch)) {
      let word = '';
      while (i < len && /[a-zA-Z0-9_]/.test(sqlStr[i])) {
        word += sqlStr[i++];
      }
      const lower = word.toLowerCase();
      if (lower === 'true') {
        tokens.push({ type: 'bool', value: true });
      } else if (lower === 'false') {
        tokens.push({ type: 'bool', value: false });
      } else if (lower === 'null') {
        tokens.push({ type: 'null' });
      } else {
        tokens.push({ type: 'kw', value: lower });
      }
      continue;
    }

    i++;
  }

  return tokens;
}

type RowContext = Record<string, any>; // keyed by sqlTableName -> row object

function resolveIdentValue(tok: { table?: string; col: string }, ctx: RowContext): any {
  initSchemaRegistry();
  if (tok.table) {
    const row = ctx[tok.table];
    if (!row) return undefined;
    const meta = tableMetaBySqlName.get(tok.table);
    const prop = meta?.colSqlToProp[tok.col] || tok.col;
    return row[prop];
  }
  for (const [sqlName, row] of Object.entries(ctx)) {
    if (!row) continue;
    const meta = tableMetaBySqlName.get(sqlName);
    const prop = meta?.colSqlToProp[tok.col] || tok.col;
    if (prop in row) return row[prop];
  }
  return undefined;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

function normalizeCompare(a: any, b: any): [any, any] {
  if (a instanceof Date) a = a.getTime();
  else if (typeof a === 'string' && ISO_DATE_RE.test(a) && (b instanceof Date || (typeof b === 'string' && ISO_DATE_RE.test(b)))) {
    const t = Date.parse(a);
    if (!Number.isNaN(t)) a = t;
  }

  if (b instanceof Date) b = b.getTime();
  else if (typeof b === 'string' && ISO_DATE_RE.test(b) && (typeof a === 'number')) {
    const t = Date.parse(b);
    if (!Number.isNaN(t)) b = t;
  }

  if (typeof a === 'string' && ISO_DATE_RE.test(a) && typeof b === 'string' && ISO_DATE_RE.test(b)) {
    a = Date.parse(a);
    b = Date.parse(b);
  }
  return [a, b];
}

function sqlLikeToRegex(pattern: string, caseInsensitive: boolean): RegExp {
  let regexStr = '^';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '%') regexStr += '.*';
    else if (ch === '_') regexStr += '.';
    else regexStr += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  regexStr += '$';
  return new RegExp(regexStr, caseInsensitive ? 'is' : 's');
}

function compilePredicate(sqlExpr: SQL): (ctx: RowContext) => boolean {
  const { sql: sqlStr, params } = dialect.sqlToQuery(sqlExpr);
  const tokens = tokenizeSql(sqlStr);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpr(): (ctx: RowContext) => boolean {
    return parseOr();
  }

  function parseOr(): (ctx: RowContext) => boolean {
    let left = parseAnd();
    while (peek()?.type === 'kw' && (peek() as any).value === 'or') {
      consume();
      const right = parseAnd();
      const l = left;
      const r = right;
      left = (ctx) => l(ctx) || r(ctx);
    }
    return left;
  }

  function parseAnd(): (ctx: RowContext) => boolean {
    let left = parseNot();
    while (peek()?.type === 'kw' && (peek() as any).value === 'and') {
      consume();
      const right = parseNot();
      const l = left;
      const r = right;
      left = (ctx) => l(ctx) && r(ctx);
    }
    return left;
  }

  function parseNot(): (ctx: RowContext) => boolean {
    if (peek()?.type === 'kw' && (peek() as any).value === 'not') {
      consume();
      const inner = parseNot();
      return (ctx) => !inner(ctx);
    }
    return parsePrimary();
  }

  function parseVal(): (ctx: RowContext) => any {
    const tok = consume();
    if (!tok) return () => undefined;
    if (tok.type === 'ident') return (ctx) => resolveIdentValue(tok, ctx);
    if (tok.type === 'param') {
      const val = params[tok.index];
      return () => val;
    }
    if (tok.type === 'number') return () => tok.value;
    if (tok.type === 'string') return () => tok.value;
    if (tok.type === 'bool') return () => tok.value;
    if (tok.type === 'null') return () => null;
    return () => undefined;
  }

  function parsePrimary(): (ctx: RowContext) => boolean {
    const tok = peek();
    if (!tok) return () => true;

    if (tok.type === 'op' && tok.value === '(') {
      consume();
      const inner = parseExpr();
      if (peek()?.type === 'op' && (peek() as any).value === ')') consume();
      return inner;
    }

    if (tok.type === 'bool') {
      consume();
      const val = tok.value;
      return () => val;
    }

    const leftVal = parseVal();
    const next = peek();
    if (!next) return (ctx) => Boolean(leftVal(ctx));

    if (next.type === 'kw' && next.value === 'is') {
      consume();
      if (peek()?.type === 'kw' && (peek() as any).value === 'not') {
        consume();
        if (peek()?.type === 'null') consume();
        return (ctx) => leftVal(ctx) !== null && leftVal(ctx) !== undefined;
      }
      if (peek()?.type === 'null') consume();
      return (ctx) => leftVal(ctx) === null || leftVal(ctx) === undefined;
    }

    if (next.type === 'kw' && next.value === 'in') {
      consume();
      if (peek()?.type === 'op' && (peek() as any).value === '(') consume();
      const listVals: Array<(ctx: RowContext) => any> = [];
      while (peek() && !(peek()?.type === 'op' && (peek() as any).value === ')')) {
        listVals.push(parseVal());
        if (peek()?.type === 'op' && (peek() as any).value === ',') consume();
      }
      if (peek()?.type === 'op' && (peek() as any).value === ')') consume();
      return (ctx) => {
        const target = leftVal(ctx);
        return listVals.some((fn) => fn(ctx) === target);
      };
    }

    if (next.type === 'kw' && (next.value === 'ilike' || next.value === 'like')) {
      const ci = next.value === 'ilike';
      consume();
      const patFn = parseVal();
      return (ctx) => {
        const str = leftVal(ctx);
        const pat = patFn(ctx);
        if (typeof str !== 'string' || typeof pat !== 'string') return false;
        return sqlLikeToRegex(pat, ci).test(str);
      };
    }

    if (next.type === 'op' && ['=', '<>', '!=', '<', '<=', '>', '>='].includes(next.value)) {
      const op = next.value;
      consume();
      const rightVal = parseVal();
      return (ctx) => {
        const [a, b] = normalizeCompare(leftVal(ctx), rightVal(ctx));
        if (op === '=') return a === b;
        if (op === '<>' || op === '!=') return a !== b;
        if (a === null || a === undefined || b === null || b === undefined) return false;
        if (op === '<') return a < b;
        if (op === '<=') return a <= b;
        if (op === '>') return a > b;
        if (op === '>=') return a >= b;
        return false;
      };
    }

    return (ctx) => Boolean(leftVal(ctx));
  }

  return parseExpr();
}

function serializeValueForJson(val: any): any {
  if (val instanceof Date) return val.toISOString();
  if (Array.isArray(val)) return val.map(serializeValueForJson);
  return val;
}

function applyDefaultsForInsert(meta: TableMeta, row: Record<string, any>): Record<string, any> {
  const result: Record<string, any> = { ...meta.colDefaults };
  for (const [k, v] of Object.entries(row)) {
    if (v !== undefined) {
      result[k] = serializeValueForJson(v);
    }
  }
  const nowIso = new Date().toISOString();
  if ('createdAt' in meta.colDefaults || Object.values(meta.colSqlToProp).includes('createdAt')) {
    if (!result.createdAt) result.createdAt = nowIso;
  }
  if (Object.values(meta.colSqlToProp).includes('updatedAt')) {
    if (!result.updatedAt) result.updatedAt = nowIso;
  }
  if (Object.values(meta.colSqlToProp).includes('lastSeenAt')) {
    if (!result.lastSeenAt) result.lastSeenAt = nowIso;
  }
  if (Object.values(meta.colSqlToProp).includes('lastReadAt')) {
    if (!result.lastReadAt) result.lastReadAt = nowIso;
  }
  if (Object.values(meta.colSqlToProp).includes('joinedAt')) {
    if (!result.joinedAt) result.joinedAt = nowIso;
  }
  if (Object.values(meta.colSqlToProp).includes('viewedAt')) {
    if (!result.viewedAt) result.viewedAt = nowIso;
  }
  return result;
}

function evaluateSqlUpdateValue(sqlExpr: SQL, row: Record<string, any>, sqlTableName: string): any {
  const { sql: sqlStr, params } = dialect.sqlToQuery(sqlExpr);
  const tokens = tokenizeSql(sqlStr);
  const ctx: RowContext = { [sqlTableName]: row };

  // Handle simple arithmetic like `"posts"."views_count" + 1` or `$1`
  if (tokens.length === 3 && tokens[1].type === 'op' && (tokens[1].value === '+' || tokens[1].value === '-')) {
    const getVal = (t: Token) => {
      if (t.type === 'ident') return Number(resolveIdentValue(t, ctx) || 0);
      if (t.type === 'number') return t.value;
      if (t.type === 'param') return Number(params[t.index] || 0);
      return 0;
    };
    const l = getVal(tokens[0]);
    const r = getVal(tokens[2]);
    return tokens[1].value === '+' ? l + r : l - r;
  }
  return undefined;
}

// ==================== JSON QUERY BUILDER ====================

interface JoinSpec {
  type: 'inner' | 'left';
  meta: TableMeta;
  on: SQL;
}

export class JsonQueryBuilder implements PromiseLike<any[]> {
  private meta: TableMeta | null = null;
  private operation: 'select' | 'insert' | 'update' | 'delete';
  private selectFields: Record<string, any> | null = null;
  private joins: JoinSpec[] = [];
  private insertValues: Record<string, any>[] = [];
  private updateValues: Record<string, any> = {};
  private whereExprs: SQL[] = [];
  private orderExprs: any[] = [];
  private limitCount: number | null = null;
  private offsetCount = 0;
  private doReturn = false;
  private conflictMode: 'none' | 'nothing' | 'update' = 'none';
  private conflictTarget: string[] | null = null;
  private conflictSet: Record<string, any> | null = null;

  constructor(table: any, op: 'select' | 'insert' | 'update' | 'delete', selectFields?: any) {
    this.operation = op;
    if (table) {
      this.meta = getTableMeta(table);
    }
    if (selectFields) {
      this.selectFields = selectFields;
    }
  }

  from(table: any): this {
    this.meta = getTableMeta(table);
    return this;
  }

  innerJoin(table: any, on: SQL): this {
    this.joins.push({ type: 'inner', meta: getTableMeta(table), on });
    return this;
  }

  leftJoin(table: any, on: SQL): this {
    this.joins.push({ type: 'left', meta: getTableMeta(table), on });
    return this;
  }

  values(val: Record<string, any> | Record<string, any>[]): this {
    this.insertValues = Array.isArray(val) ? val : [val];
    return this;
  }

  set(val: Record<string, any>): this {
    this.updateValues = val;
    return this;
  }

  where(...conds: Array<SQL | undefined>): this {
    for (const c of conds) {
      if (c) this.whereExprs.push(c);
    }
    return this;
  }

  orderBy(...orders: any[]): this {
    this.orderExprs.push(...orders.filter(Boolean));
    return this;
  }

  groupBy(..._args: any[]): this {
    return this;
  }

  limit(n: number): this {
    this.limitCount = n;
    return this;
  }

  offset(n: number): this {
    this.offsetCount = n;
    return this;
  }

  returning(_fields?: Record<string, any>): this {
    this.doReturn = true;
    return this;
  }

  onConflictDoNothing(opts?: { target?: any }): this {
    this.conflictMode = 'nothing';
    if (opts?.target && this.meta) {
      const targets = Array.isArray(opts.target) ? opts.target : [opts.target];
      this.conflictTarget = targets
        .map((t: any) => (t && t.name ? this.meta!.colSqlToProp[t.name] : null))
        .filter(Boolean) as string[];
    }
    return this;
  }

  onConflictDoUpdate(opts: { target: any; set: Record<string, any> }): this {
    this.conflictMode = 'update';
    if (this.meta) {
      const targets = Array.isArray(opts.target) ? opts.target : [opts.target];
      this.conflictTarget = targets
        .map((t: any) => (t && t.name ? this.meta!.colSqlToProp[t.name] : null))
        .filter(Boolean) as string[];
    }
    this.conflictSet = opts.set;
    return this;
  }

  private async execute(): Promise<any> {
    const meta = this.meta;
    if (!meta) throw new Error('No table specified for query');

    if (this.operation === 'select') {
      const baseRows = await readTableDirect<Record<string, any>>(meta.jsonName);
      let contexts: RowContext[] = baseRows.map((r) => ({ [meta.sqlName]: r }));

      for (const j of this.joins) {
        const joinRows = await readTableDirect<Record<string, any>>(j.meta.jsonName);
        const onPred = compilePredicate(j.on);
        const nextContexts: RowContext[] = [];

        for (const ctx of contexts) {
          let matched = false;
          for (const jr of joinRows) {
            const candidate: RowContext = { ...ctx, [j.meta.sqlName]: jr };
            if (onPred(candidate)) {
              nextContexts.push(candidate);
              matched = true;
            }
          }
          if (!matched && j.type === 'left') {
            nextContexts.push({ ...ctx, [j.meta.sqlName]: null });
          }
        }
        contexts = nextContexts;
      }

      if (this.whereExprs.length > 0) {
        const preds = this.whereExprs.map(compilePredicate);
        contexts = contexts.filter((ctx) => preds.every((p) => p(ctx)));
      }

      // Check for count(*) / count() aggregate query with any alias
      if (this.selectFields) {
        const entries = Object.entries(this.selectFields);
        const countAliases: string[] = [];
        for (const [alias, target] of entries) {
          if (is(target, SQL)) {
            const { sql: s } = dialect.sqlToQuery(target);
            if (/\bcount\s*\(/i.test(s)) {
              countAliases.push(alias);
            }
          }
        }
        if (countAliases.length > 0 && countAliases.length === entries.length) {
          const row: Record<string, number> = {};
          for (const alias of countAliases) {
            row[alias] = contexts.length;
          }
          return [row];
        }
      }

      // Apply ordering
      if (this.orderExprs.length > 0) {
        const comparators = this.orderExprs.map((ord) => {
          const sqlExpr = is(ord, SQL) ? ord : null;
          if (sqlExpr) {
            const { sql: sqlStr } = dialect.sqlToQuery(sqlExpr);
            const tokens = tokenizeSql(sqlStr);
            const ident = tokens.find((t): t is Extract<Token, { type: 'ident' }> => t.type === 'ident');
            const isDesc = tokens.some((t) => t.type === 'kw' && t.value === 'desc');
            return { ident, isDesc };
          }
          if (ord && typeof ord === 'object' && 'name' in ord) {
            const col = ord as PgColumn;
            const tableMeta = tableMetaByObj.get((col as any).table);
            return {
              ident: { type: 'ident' as const, table: tableMeta?.sqlName, col: col.name },
              isDesc: false,
            };
          }
          return null;
        }).filter(Boolean) as Array<{ ident: { table?: string; col: string }; isDesc: boolean }>;

        if (comparators.length > 0) {
          contexts.sort((ctxA, ctxB) => {
            for (const cmp of comparators) {
              const rawA = resolveIdentValue(cmp.ident, ctxA);
              const rawB = resolveIdentValue(cmp.ident, ctxB);
              const [a, b] = normalizeCompare(rawA, rawB);
              if (a === b) continue;
              if (a === undefined || a === null) return cmp.isDesc ? 1 : -1;
              if (b === undefined || b === null) return cmp.isDesc ? -1 : 1;
              const diff = a < b ? -1 : 1;
              return cmp.isDesc ? -diff : diff;
            }
            return 0;
          });
        }
      }

      if (this.offsetCount > 0) {
        contexts = contexts.slice(this.offsetCount);
      }
      if (this.limitCount !== null) {
        contexts = contexts.slice(0, this.limitCount);
      }

      // Project fields
      return contexts.map((ctx) => {
        if (!this.selectFields) {
          return ctx[meta.sqlName];
        }
        const projected: Record<string, any> = {};
        for (const [alias, target] of Object.entries(this.selectFields)) {
          if (target instanceof PgTable) {
            const targetMeta = getTableMeta(target);
            projected[alias] = ctx[targetMeta.sqlName] ?? null;
          } else if (target && typeof target === 'object' && 'name' in target) {
            const col = target as PgColumn;
            const targetMeta = tableMetaByObj.get((col as any).table) || meta;
            const row = ctx[targetMeta.sqlName];
            const prop = targetMeta.colSqlToProp[col.name] || col.name;
            projected[alias] = row ? row[prop] : undefined;
          }
        }
        return projected;
      });
    }

    if (this.operation === 'insert') {
      return withTableLock(meta.jsonName, async () => {
        const rows = await readTableDirect<Record<string, any>>(meta.jsonName);
        let maxId = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
        const affected: Record<string, any>[] = [];

        const conflictKeySets =
          this.conflictTarget && this.conflictTarget.length > 0
            ? [this.conflictTarget]
            : meta.uniqueGroups;

        for (const rawVal of this.insertValues) {
          const prepared = applyDefaultsForInsert(meta, rawVal);

          let existingIndex = -1;
          if (this.conflictMode !== 'none' && conflictKeySets.length > 0) {
            existingIndex = rows.findIndex((existingRow) =>
              conflictKeySets.some((keySet) =>
                keySet.every(
                  (prop) =>
                    prepared[prop] !== undefined &&
                    existingRow[prop] === prepared[prop]
                )
              )
            );
          }

          if (existingIndex !== -1) {
            if (this.conflictMode === 'nothing') {
              continue;
            }
            if (this.conflictMode === 'update' && this.conflictSet) {
              const updatedRow = { ...rows[existingIndex] };
              for (const [k, v] of Object.entries(this.conflictSet)) {
                if (v !== undefined) {
                  updatedRow[k] = serializeValueForJson(v);
                }
              }
              rows[existingIndex] = updatedRow;
              affected.push(updatedRow);
              continue;
            }
          }

          maxId += 1;
          const newRow = {
            id: maxId,
            ...prepared,
          };
          rows.push(newRow);
          affected.push(newRow);
        }

        await writeTableDirect(meta.jsonName, rows);
        return this.doReturn ? affected : affected;
      });
    }

    if (this.operation === 'update') {
      return withTableLock(meta.jsonName, async () => {
        const rows = await readTableDirect<Record<string, any>>(meta.jsonName);
        const preds = this.whereExprs.map(compilePredicate);
        const updated: Record<string, any>[] = [];

        const nextRows = rows.map((row) => {
          const ctx: RowContext = { [meta.sqlName]: row };
          const matches = preds.length === 0 || preds.every((p) => p(ctx));
          if (!matches) return row;

          const nextRow = { ...row };
          for (const [k, v] of Object.entries(this.updateValues)) {
            if (v === undefined) continue;
            if (is(v, SQL)) {
              const computed = evaluateSqlUpdateValue(v, row, meta.sqlName);
              if (computed !== undefined) nextRow[k] = computed;
            } else {
              nextRow[k] = serializeValueForJson(v);
            }
          }
          if (Object.values(meta.colSqlToProp).includes('updatedAt') && !('updatedAt' in this.updateValues)) {
            nextRow.updatedAt = new Date().toISOString();
          }
          updated.push(nextRow);
          return nextRow;
        });

        await writeTableDirect(meta.jsonName, nextRows);
        return this.doReturn ? updated : updated;
      });
    }

    if (this.operation === 'delete') {
      return withTableLock(meta.jsonName, async () => {
        const rows = await readTableDirect<Record<string, any>>(meta.jsonName);
        const preds = this.whereExprs.map(compilePredicate);
        const deleted: Record<string, any>[] = [];
        const remaining: Record<string, any>[] = [];

        for (const row of rows) {
          const ctx: RowContext = { [meta.sqlName]: row };
          const matches = preds.length === 0 || preds.every((p) => p(ctx));
          if (matches) {
            deleted.push(row);
          } else {
            remaining.push(row);
          }
        }

        await writeTableDirect(meta.jsonName, remaining);
        return this.doReturn ? deleted : deleted;
      });
    }

    return [];
  }

  then<TResult1 = any[], TResult2 = never>(
    onfulfilled?: ((value: any[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled as any, onrejected);
  }
}

export const db = {
  select: (fields?: Record<string, any>) => new JsonQueryBuilder(null, 'select', fields),
  insert: (table: any) => new JsonQueryBuilder(table, 'insert'),
  update: (table: any) => new JsonQueryBuilder(table, 'update'),
  delete: (table: any) => new JsonQueryBuilder(table, 'delete'),
};

export async function createPool() {
  return null;
}
