/**
 * Example usage of NoSQLite
 */
import { NoSQLite } from './src/index.js';
async function example() {
    console.log('Starting NoSQLite example...');
    // Initialize database
    const db = new NoSQLite('./test-data/example-db');
    await db.initialize();
    try {
        // Get a collection
        const users = await db.collection('users');
        // Insert some documents
        console.log('Inserting documents...');
        await users.insertOne({ name: 'Alice', age: 30, email: 'alice@example.com' });
        await users.insertOne({ name: 'Bob', age: 25, email: 'bob@example.com' });
        await users.insertOne({ name: 'Charlie', age: 35, email: 'charlie@example.com' });
        // Create an index on age for better query performance
        console.log('Creating index on age...');
        await users.createIndex({ age: 1 });
        // Find documents
        console.log('Querying documents...');
        // Find all users
        const allUsers = await users.find();
        console.log('All users:', allUsers);
        // Find users older than 25
        const olderUsers = await users.find({ age: { $gt: 25 } });
        console.log('Users older than 25:', olderUsers);
        // Find user by name
        const alice = await users.findOne({ name: 'Alice' });
        console.log('Alice:', alice);
        // Update a document
        console.log('Updating document...');
        await users.updateOne({ name: 'Alice' }, { $set: { age: 31, city: 'New York' } });
        // Verify update
        const updatedAlice = await users.findOne({ name: 'Alice' });
        console.log('Updated Alice:', updatedAlice);
        // Count documents
        const totalUsers = await users.countDocuments();
        console.log('Total users:', totalUsers);
        const youngerUsers = await users.countDocuments({ age: { $lt: 30 } });
        console.log('Users younger than 30:', youngerUsers);
        // Get database stats
        console.log('Database stats:', await db.getStats());
        // List collections
        console.log('Collections:', await db.listCollections());
    }
    catch (error) {
        console.error('Error:', error);
    }
    finally {
        // Close database
        await db.close();
        console.log('Database closed.');
    }
}
// Run the example
example().catch(console.error);
