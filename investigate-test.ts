import { NoSQLite } from './dist/index.js';

async function investigateQueryIssues() {
  console.log('🔍 Investigating query matching issues...\n');
  
  try {
    const db = new NoSQLite('./investigate-test', {
      memtableSize: 1024 * 1024,
    });

    await db.initialize();
    const users = await db.collection('users');

    // Insert test data
    console.log('Inserting test users...');
    await users.insertOne({ name: 'Alice', age: 25, city: 'New York', salary: 50000 });
    await users.insertOne({ name: 'Bob', age: 30, city: 'San Francisco', salary: 75000 });
    await users.insertOne({ name: 'Charlie', age: 35, city: 'New York', salary: 60000 });
    console.log('✅ Inserted 3 users\n');

    // Get all documents to see what's actually stored
    console.log('All stored documents:');
    const allUsers = await users.find({});
    allUsers.forEach((user, index) => {
      console.log(`${index + 1}. Name: "${user.name}", Age: ${user.age}, City: "${user.city}", Salary: ${user.salary}`);
    });
    console.log();

    // Test city queries
    console.log('Testing city queries...');
    const nyUsers = await users.find({ city: 'New York' });
    console.log(`Query { city: 'New York' } returned ${nyUsers.length} users`);
    nyUsers.forEach(user => console.log(`  - ${user.name} from ${user.city}`));

    const sfUsers = await users.find({ city: 'San Francisco' });
    console.log(`Query { city: 'San Francisco' } returned ${sfUsers.length} users`);
    sfUsers.forEach(user => console.log(`  - ${user.name} from ${user.city}`));

    // Test age range queries
    console.log('\nTesting age range queries...');
    const olderThan30 = await users.find({ age: { $gt: 30 } });
    console.log(`Query { age: { $gt: 30 } } returned ${olderThan30.length} users`);
    olderThan30.forEach(user => console.log(`  - ${user.name}, age ${user.age}`));

    const ageRange = await users.find({ age: { $gte: 25, $lte: 35 } });
    console.log(`Query { age: { $gte: 25, $lte: 35 } } returned ${ageRange.length} users`);
    ageRange.forEach(user => console.log(`  - ${user.name}, age ${user.age}`));

    await db.close();
    
  } catch (error) {
    console.error('Investigation failed:', error);
    if (error instanceof Error) {
      console.error(error.stack);
    }
  }
}

investigateQueryIssues();