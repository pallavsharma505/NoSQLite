import { NoSQLite } from './dist/index.js';

async function testWithoutIndexes() {
  console.log('🔍 Testing queries without indexes...\n');
  
  try {
    const db = new NoSQLite('./no-index-test', {
      memtableSize: 1024 * 1024,
    });

    await db.initialize();
    const collection = await db.collection('no_index_test');

    // Insert the exact same data as the failing test
    console.log('Inserting test data...');
    const users = [
      { name: 'Alice', age: 25, city: 'New York', salary: 50000 },
      { name: 'Bob', age: 30, city: 'San Francisco', salary: 75000 },
      { name: 'Charlie', age: 35, city: 'New York', salary: 60000 },
      { name: 'Diana', age: 28, city: 'Los Angeles', salary: 55000 },
      { name: 'Eve', age: 42, city: 'Seattle', salary: 80000 }
    ];

    for (const user of users) {
      await collection.insertOne(user);
    }
    console.log('✅ Inserted 5 users\n');

    // DON'T create any indexes - force full scan

    // Test the same queries that were failing
    console.log('Testing queries WITHOUT indexes...');
    
    const allUsers = await collection.find({});
    console.log(`Total users: ${allUsers.length}`);
    
    const aliceUsers = await collection.find({ name: 'Alice' });
    console.log(`Users named Alice: ${aliceUsers.length}`);
    
    const nyUsers = await collection.find({ city: 'New York' });
    console.log(`Users in New York: ${nyUsers.length}`);
    nyUsers.forEach(user => console.log(`  - ${user.name} from ${user.city}`));
    
    const olderThan30 = await collection.find({ age: { $gt: 30 } });
    console.log(`Users older than 30: ${olderThan30.length}`);
    olderThan30.forEach(user => console.log(`  - ${user.name}, age ${user.age}`));
    
    const ageRange = await collection.find({ age: { $gte: 25, $lte: 35 } });
    console.log(`Users aged 25-35: ${ageRange.length}`);
    ageRange.forEach(user => console.log(`  - ${user.name}, age ${user.age}`));

    const highSalary = await collection.find({ salary: { $gte: 60000 } });
    console.log(`Users with high salary: ${highSalary.length}`);
    highSalary.forEach(user => console.log(`  - ${user.name}, salary $${user.salary}`));

    await db.close();
    
  } catch (error) {
    console.error('No-index test failed:', error);
    if (error instanceof Error) {
      console.error(error.stack);
    }
  }
}

testWithoutIndexes();