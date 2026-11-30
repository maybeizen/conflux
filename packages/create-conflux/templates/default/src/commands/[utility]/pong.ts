import { defineCommand } from "@confluxjs/conflux";

export default defineCommand({
  name: "pong",
  description: "Reply with Ping!",
  async run(ctx) {
    await ctx.message.reply("Ping!");
  },
});
