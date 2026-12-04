// holds the server-side Pusher client
// it will fail if a PUSHER_* variable is not set in .env

import Pusher from 'pusher';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}

export const pusher = new Pusher({
  appId: requireEnv('PUSHER_APP_ID'),
  key: requireEnv('PUSHER_KEY'),
  secret: requireEnv('PUSHER_SECRET'),
  cluster: requireEnv('PUSHER_CLUSTER'),
  useTLS: true,
});
