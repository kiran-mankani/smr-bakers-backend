import mongoose from "mongoose";
import env from "./env.js";

// Reject unknown query fields instead of silently matching everything
mongoose.set("strictQuery", true);

/* Indexes from the old schema that would break the new one
   (e.g. refresh tokens are now stored hashed under `tokenHash`, so the
   old unique `token_1` index would reject every new login). */
const LEGACY_INDEXES = [["refreshtokens", "token_1"]];

const dropLegacyIndexes = async (connection) => {
  for (const [collection, index] of LEGACY_INDEXES) {
    try {
      await connection.db.collection(collection).dropIndex(index);
      console.log(`🧹 Dropped legacy index ${collection}.${index}`);
    } catch {
      /* index (or collection) doesn't exist — nothing to do */
    }
  }
};

/* Cached so serverless cold starts / repeated calls reuse one connection */
let connectionPromise = null;

const connectDB = async () => {
  if (connectionPromise) return connectionPromise;

  connectionPromise = mongoose
    .connect(env.MONGO_URI)
    .then(async (conn) => {
      console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
      await dropLegacyIndexes(conn.connection);
      return conn;
    })
    .catch((error) => {
      console.error(`❌ MongoDB Error: ${error.message}`);
      process.exit(1);
    });

  return connectionPromise;
};

export default connectDB;
