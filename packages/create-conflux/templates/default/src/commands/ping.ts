import { defineCommand } from "@confluxjs/conflux";

export default defineCommand({
  name: "ping",
  description: "Check bot latency",
  cooldown: 3_000,
  async run(ctx) {
    await ctx.message.reply("Pong!");
  },
});
