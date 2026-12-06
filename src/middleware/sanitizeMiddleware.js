/* =====================================================================
   NoSQL-injection guard.
   Strips keys starting with "$" or containing "." from req.body and
   req.params, so a body like { "email": { "$gt": "" } } can't turn a
   lookup into "match any user".
   (express-mongo-sanitize is not compatible with Express 5, whose
   req.query is a read-only getter — query values are coerced to plain
   strings in the services via the `qs()` helper instead.)
   ===================================================================== */

const clean = (value) => {
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === "object" && !(value instanceof Date) && !Buffer.isBuffer(value)) {
    for (const key of Object.keys(value)) {
      if (key.startsWith("$") || key.includes(".")) {
        delete value[key];
      } else {
        value[key] = clean(value[key]);
      }
    }
  }
  return value;
};

const sanitize = (req, res, next) => {
  if (req.body) clean(req.body);
  if (req.params) clean(req.params);
  next();
};

export default sanitize;
