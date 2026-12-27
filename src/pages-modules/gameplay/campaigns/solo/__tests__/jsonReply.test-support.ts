/** A JSON reply as the solo screen reads it: only status 200 counts as ok. */
export const respond = (data: unknown, status = 200) => ({
  ok: status === 200,
  json: async () => data,
  status,
});
