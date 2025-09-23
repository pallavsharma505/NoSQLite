import { NoSQLite } from './dist/index.js';

async function debugQueryMatching() {
  console.log('🔍 Deep debugging query matching issues...\n');
  
  try {
    const db = new NoSQLite('./debug-query', {
      memtableSize: 1024 * 1024,
    });

    await db.initialize();
    const collection = await db.collection('debug');

    // Insert specific test data
    console.log('Inserting debug data...');
    const aliceId = await collection.insertOne({ 
      name: 'Alice', 
      age: 25, 
      city: 'New York', 
      salary: 50000 
    });
    const bobId = await collection.insertOne({ 
      name: 'Bob', 
      age: 30, 
      city: 'San Francisco', 
      salary: 75000 
    });
    const charlieId = await collection.insertOne({ 
      name: 'Charlie', 
      age: 35, 
      city: 'New York', 
      salary: 60000 
    });

    console.log(`Inserted Alice: ${aliceId.insertedId}`);
    console.log(`Inserted Bob: ${bobId.insertedId}`);
    console.log(`Inserted Charlie: ${charlieId.insertedId}`);

    // Get all documents and inspect them
    console.log('\nAll documents in database:');
    const allDocs = await collection.find({});
    allDocs.forEach((doc, i) => {
      console.log(`${i + 1}. ID: ${doc._id}`);
      console.log(`   Name: "${doc.name}" (type: ${typeof doc.name})`);
      console.log(`   Age: ${doc.age} (type: ${typeof doc.age})`);
      console.log(`   City: "${doc.city}" (type: ${typeof doc.city})`);
      console.log(`   Salary: ${doc.salary} (type: ${typeof doc.salary})`);
      console.log();
    });

    // Test exact city matching step by step
    console.log('Testing city queries step by step...');
    
    console.log('\n1. Query: { city: "New York" }');
    const nyQuery1 = await collection.find({ city: 'New York' });
    console.log(`   Result count: ${nyQuery1.length}`);
    nyQuery1.forEach(doc => console.log(`   - ${doc.name} from "${doc.city}"`));

    console.log('\n2. Query: { city: "San Francisco" }');
    const sfQuery = await collection.find({ city: 'San Francisco' });
    console.log(`   Result count: ${sfQuery.length}`);
    sfQuery.forEach(doc => console.log(`   - ${doc.name} from "${doc.city}"`));

    // Test manual filtering to see if the issue is in the storage or the query engine
    console.log('\n3. Manual filtering check:');
    const manualNY = allDocs.filter(doc => doc.city === 'New York');
    console.log(`   Manual filter for "New York": ${manualNY.length} results`);
    manualNY.forEach(doc => console.log(`   - ${doc.name} from "${doc.city}"`));

    // Test age range queries
    console.log('\n4. Age range query: { age: { $gt: 30 } }');
    const ageGt30 = await collection.find({ age: { $gt: 30 } });
    console.log(`   Result count: ${ageGt30.length}`);
    ageGt30.forEach(doc => console.log(`   - ${doc.name}, age ${doc.age}`));

    // Manual age filtering
    console.log('\n5. Manual age filtering check:');
    const manualAgeGt30 = allDocs.filter(doc => doc.age > 30);
    console.log(`   Manual filter for age > 30: ${manualAgeGt30.length} results`);
    manualAgeGt30.forEach(doc => console.log(`   - ${doc.name}, age ${doc.age}`));

    await db.close();
    
  } catch (error) {
    console.error('Debug failed:', error);
    if (error instanceof Error) {
      console.error(error.stack);
    }
  }
}

debugQueryMatching();