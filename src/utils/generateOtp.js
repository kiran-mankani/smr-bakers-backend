import crypto from "crypto";

export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;

/**
 * Generate a 6-digit numeric OTP using a CSPRNG (Math.random is predictable)
 */
const generateOtp = () => crypto.randomInt(100000, 1000000).toString();

/**
 * Hash OTP before storing (so DB doesn't hold plaintext OTP)
 */
const hashOtp = (otp) => crypto.createHash("sha256").update(String(otp)).digest("hex");

const getOtpExpiry = () => new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

export { generateOtp, hashOtp, getOtpExpiry };
