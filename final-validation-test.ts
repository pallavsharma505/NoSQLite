import { NoSQLite } from './dist/index.js';

interface TestResult {
  name: string;
  passed: boolean;
  details?: string;
  error?: string;
}

async function runAllTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];
  
  try {
    console.log('🧪 Running complete NoSQLite validation tests...\n');
    
    const db = new NoSQLite('./final-test', {
      memtableSize: 1024 * 1024,
      maxLevel0Tables: 4,
      compactionThreshold: 10,
      bloomFilterBitsPerKey: 10
    });

    await db.initialize();
    const collection = await db.collection('test_collection');

    // Test 1: Document Insertion
    try {
      const insertResult = await collection.insertOne({ 
        name: 'John Doe', 
        age: 30, 
        email: 'john@example.com',
        tags: ['developer', 'javascript'],
        settings: { theme: 'dark', notifications: true }
      });
      
      results.push({
        name: 'Document Insertion',
        passed: !!insertResult.insertedId,
        details: `Inserted document with ID: ${insertResult.insertedId}`
      });
    } catch (error) {
      results.push({
        name: 'Document Insertion',
        passed: false,
        error: String(error)
      });
    }

    // Test 2: Document Retrieval
    try {
      const foundDoc = await collection.findOne({ name: 'John Doe' });
      const passed = foundDoc !== null && foundDoc.name === 'John Doe';
      
      results.push({
        name: 'Document Retrieval',
        passed,
        details: passed ? `Found document: ${foundDoc?.name}` : 'Document not found'
      });
    } catch (error) {
      results.push({
        name: 'Document Retrieval',
        passed: false,
        error: String(error)
      });
    }

    // Test 3: Multiple Document Insertion
    try {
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

      const allDocs = await collection.find({});
      const passed = allDocs.length >= 6; // Original + 5 new
      
      results.push({
        name: 'Multiple Document Insertion',
        passed,
        details: `Total documents in collection: ${allDocs.length}`
      });
    } catch (error) {
      results.push({
        name: 'Multiple Document Insertion',
        passed: false,
        error: String(error)
      });
    }

    // Test 4: Index Creation
    try {
      await collection.createIndex({ age: 1 }, { name: 'age_index' });
      await collection.createIndex({ city: 1 }, { name: 'city_index' });
      
      results.push({
        name: 'Index Creation',
        passed: true,
        details: 'Created age and city indexes'
      });
    } catch (error) {
      results.push({
        name: 'Index Creation',
        passed: false,
        error: String(error)
      });
    }

    // Test 5: Exact Match Queries
    try {
      const aliceResults = await collection.find({ name: 'Alice' });
      const nyResults = await collection.find({ city: 'New York' });
      
      const passed = aliceResults.length === 1 && nyResults.length === 2;
      
      results.push({
        name: 'Exact Match Queries',
        passed,
        details: `Found ${aliceResults.length} Alice, ${nyResults.length} in NY`
      });
    } catch (error) {
      results.push({
        name: 'Exact Match Queries',
        passed: false,
        error: String(error)
      });
    }

    // Test 6: Range Queries
    try {
      const olderThan30 = await collection.find({ age: { $gt: 30 } });
      const youngAdults = await collection.find({ age: { $gte: 25, $lte: 35 } });
      const highSalary = await collection.find({ salary: { $gte: 60000 } });
      
      const passed = olderThan30.length >= 2 && youngAdults.length >= 4 && highSalary.length >= 3;
      
      results.push({
        name: 'Range Queries',
        passed,
        details: `>30: ${olderThan30.length}, 25-35: ${youngAdults.length}, high salary: ${highSalary.length}`
      });
    } catch (error) {
      results.push({
        name: 'Range Queries',
        passed: false,
        error: String(error)
      });
    }

    // Test 7: Complex Queries
    try {
      const complexQuery = await collection.find({ 
        city: 'New York', 
        age: { $gte: 30 } 
      });
      
      const inQuery = await collection.find({ 
        city: { $in: ['New York', 'San Francisco'] } 
      });
      
      const passed = complexQuery.length >= 1 && inQuery.length >= 3;
      
      results.push({
        name: 'Complex Queries',
        passed,
        details: `NY + age>=30: ${complexQuery.length}, NY or SF: ${inQuery.length}`
      });
    } catch (error) {
      results.push({
        name: 'Complex Queries',
        passed: false,
        error: String(error)
      });
    }

    // Test 8: Sorting
    try {
      const sortedByAge = await collection.find({}, { sort: { age: 1 } });
      const sortedBySalary = await collection.find({}, { sort: { salary: -1 } });
      
      // Check if age sorting is correct (ascending)
      let ageSorted = true;
      for (let i = 1; i < sortedByAge.length; i++) {
        if (sortedByAge[i].age < sortedByAge[i-1].age) {
          ageSorted = false;
          break;
        }
      }
      
      // Check if salary sorting is correct (descending)
      let salarySorted = true;
      for (let i = 1; i < sortedBySalary.length; i++) {
        if (sortedBySalary[i].salary > sortedBySalary[i-1].salary) {
          salarySorted = false;
          break;
        }
      }
      
      const passed = ageSorted && salarySorted;
      
      results.push({
        name: 'Sorting',
        passed,
        details: `Age ascending: ${ageSorted}, Salary descending: ${salarySorted}`
      });
    } catch (error) {
      results.push({
        name: 'Sorting',
        passed: false,
        error: String(error)
      });
    }

    // Test 9: Pagination
    try {
      const page1 = await collection.find({}, { limit: 2 });
      const page2 = await collection.find({}, { skip: 2, limit: 2 });
      const page3 = await collection.find({}, { skip: 4, limit: 2 });
      
      const passed = page1.length === 2 && page2.length === 2 && page3.length >= 1;
      
      results.push({
        name: 'Pagination',
        passed,
        details: `Page sizes: ${page1.length}, ${page2.length}, ${page3.length}`
      });
    } catch (error) {
      results.push({
        name: 'Pagination',
        passed: false,
        error: String(error)
      });
    }

    // Test 10: Updates
    try {
      const updateResult = await collection.updateOne(
        { name: 'Alice' },
        { $set: { age: 26, city: 'Boston', updated: true } }
      );
      
      const updatedDoc = await collection.findOne({ name: 'Alice' });
      const passed = updateResult.modifiedCount === 1 && 
                    updatedDoc?.age === 26 && 
                    updatedDoc?.city === 'Boston';
      
      results.push({
        name: 'Document Updates',
        passed,
        details: `Modified: ${updateResult.modifiedCount}, Alice age: ${updatedDoc?.age}, city: ${updatedDoc?.city}`
      });
    } catch (error) {
      results.push({
        name: 'Document Updates',
        passed: false,
        error: String(error)
      });
    }

    // Test 11: Deletes
    try {
      const beforeCount = (await collection.find({})).length;
      const deleteResult = await collection.deleteOne({ name: 'Charlie' });
      const afterCount = (await collection.find({})).length;
      
      const passed = deleteResult.deletedCount === 1 && afterCount === beforeCount - 1;
      
      results.push({
        name: 'Document Deletes',
        passed,
        details: `Deleted: ${deleteResult.deletedCount}, Count: ${beforeCount} → ${afterCount}`
      });
    } catch (error) {
      results.push({
        name: 'Document Deletes',
        passed: false,
        error: String(error)
      });
    }

    // Test 12: Nested Field Queries
    try {
      const nestedResult = await collection.find({ 'settings.theme': 'dark' });
      const passed = nestedResult.length >= 1;
      
      results.push({
        name: 'Nested Field Queries',
        passed,
        details: `Found ${nestedResult.length} documents with dark theme`
      });
    } catch (error) {
      results.push({
        name: 'Nested Field Queries',
        passed: false,
        error: String(error)
      });
    }

    await db.close();

  } catch (error) {
    results.push({
      name: 'Database Operations',
      passed: false,
      error: `Critical error: ${error}`
    });
  }

  return results;
}

async function main() {
  try {
    const results = await runAllTests();
    
    console.log('\n📊 Test Results Summary:');
    console.log('=' .repeat(60));
    
    let passed = 0;
    let total = results.length;
    
    for (const result of results) {
      const status = result.passed ? '✅ PASS' : '❌ FAIL';
      console.log(`${status} | ${result.name}`);
      
      if (result.details) {
        console.log(`      ${result.details}`);
      }
      
      if (result.error) {
        console.log(`      Error: ${result.error}`);
      }
      
      if (result.passed) passed++;
    }
    
    console.log('=' .repeat(60));
    console.log(`Overall: ${passed}/${total} tests passed (${Math.round(passed/total*100)}%)`);
    
    if (passed === total) {
      console.log('\n🎉 ALL TESTS PASSED! NoSQLite is working correctly!');
    } else {
      console.log(`\n⚠️  ${total - passed} tests failed. See details above.`);
    }
    
  } catch (error) {
    console.error('Test suite failed:', error);
  }
}

main();