import { defineEvent } from "@confluxjs/conflux";

export default defineEvent<"ready">(
  (ctx) => {
    console.log(`Logged in as ${ctx.client.user?.username ?? "unknown"}`);
  },
  { once: true },
);
