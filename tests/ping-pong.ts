import { config } from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { BotClient } from '../src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: join(__dirname, '../examples/.env') });

// Integration test: join meeting, wait for ping, reply pong
async function test() {
  const bot = new BotClient({
    bbbApiUrl: process.env.BBB_API_URL!,
    bbbSecret: process.env.BBB_SECRET!,
    meetingId: process.env.BBB_MEETING_ID!,
    botName: 'TestBot',
    role: (process.env.BBB_BOT_ROLE as 'viewer' | 'moderator') || 'viewer',
  });

  let receivedPing = false;
  let sentPong = false;

  bot.on('error', (error) => {
    console.error('Error:', error.message);
    process.exit(1);
  });

  bot.onPublicMessage(async (msg) => {
    console.log(`Received: ${msg.message}`);

    if (msg.message.toLowerCase() === 'ping') {
      receivedPing = true;
      await bot.sendPublicMessage('pong');
      sentPong = true;
      console.log('Sent pong');

      // Test passed
      await bot.leave();
      console.log('Test passed: received ping, sent pong');
      process.exit(0);
    }
  });

  try {
    await bot.join();
    console.log('Bot joined. Send "ping" in public chat to test.');

    // Timeout after 60 seconds
    setTimeout(async () => {
      console.log('Test timeout - no ping received');
      await bot.leave();
      process.exit(1);
    }, 60000);
  } catch (error) {
    console.error('Failed to join:', error);
    process.exit(1);
  }
}

test();
