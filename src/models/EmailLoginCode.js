import mongoose from "mongoose";

/* =====================================================================
   One-time sign-in codes for password-less customer login.
   Kept apart from User so a code can be sent to an email that has no
   account yet (the account is created only after the code is verified).
   Documents delete themselves shortly after expiry (TTL index).
   ===================================================================== */

const emailLoginCodeSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    codeHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0 },
    lastSentAt: { type: Date, required: true },
  },
  { timestamps: false }
);

// Remove the record an hour after the code expires
emailLoginCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 60 * 60 });

const EmailLoginCode = mongoose.model("EmailLoginCode", emailLoginCodeSchema);
export default EmailLoginCode;
