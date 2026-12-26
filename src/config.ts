export const config = {
  jetstreamUrl: process.env.JETSTREAM_URL ?? "https://jetstream.us-west.bsky.network",
  databasePath: process.env.DATABASE_PATH ?? "data/labeler.db",
  /** Sent to link shorteners when following short links. */
  userAgent: process.env.USER_AGENT ?? "link-expander/0.1",
};
