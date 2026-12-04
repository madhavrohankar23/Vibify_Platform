import { MongoClient } from 'mongodb';
export default async function teardown() {
  const uri = process.env.PW_MONGO_URI;
  if (!uri || !/^mongodb:\/\/127\.0\.0\.1:27017\/vibify_browser_test_[a-f0-9]{32}$/.test(uri)) throw new Error('Refusing to clean an unexpected test database');
  const client = await MongoClient.connect(uri);
  try { await client.db().dropDatabase(); } finally { await client.close(); }
}
