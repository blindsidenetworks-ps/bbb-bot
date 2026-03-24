import { config } from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { BotClient } from '../src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: join(__dirname, '.env') });

const bot = new BotClient({
  bbbApiUrl: process.env.BBB_API_URL!,
  bbbSecret: process.env.BBB_SECRET!,
  meetingId: process.env.BBB_MEETING_ID!,
  botName: 'PingPongBot',
  role: (process.env.BBB_BOT_ROLE as 'viewer' | 'moderator') || 'viewer',
  debug: true,
});

bot.on('connected', () => {
  console.log('Bot connected to meeting');
});

bot.on('disconnected', () => {
  console.log('Bot disconnected');
});

bot.on('error', (error) => {
  console.error('Bot error:', error.message);
});

bot.onPublicMessage(async (msg) => {
  console.log(`[${msg.senderName}]: ${msg.message}`);

  if (msg.message.toLowerCase() === 'ping') {
    await bot.sendPublicMessage('pong');
  }
});

bot.onPrivateMessage(async (msg) => {
  console.log(`[PM from ${msg.senderName}]: ${msg.message}`);

  if (msg.message.toLowerCase() === 'ping') {
    await bot.sendPrivateMessage(msg.senderId, 'pong');
  }
});

async function main() {
  try {
    console.log('Joining meeting...');
    await bot.join();
    console.log('Bot is running. Send "ping" in chat to get "pong".');

    // Keep running until interrupted
    process.on('SIGINT', async () => {
      console.log('\nLeaving meeting...');
      await bot.leave();
      process.exit(0);
    });
  } catch (error) {
    console.error('Failed to join:', error);
    process.exit(1);
  }
}

main();
