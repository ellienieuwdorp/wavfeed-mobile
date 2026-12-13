/** Add the reminder's eligible Upcoming rows beyond the normal shelf limit, once each (ADR-0031). */
export function noticeShelf(eligible: string, ahead: string, keys: readonly string[]) {
  if (!keys.length) return { sql: '', params: [] };
  return {
    sql: `union ${eligible} and r.release_date >= ?
      and (r.item_type, r.item_id) in (select substr(value, 1, 1), cast(substr(value, 3) as integer) from json_each(?))`,
    params: [ahead, JSON.stringify(keys)],
  };
}
