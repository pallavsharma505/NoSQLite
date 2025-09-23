import * as fs from 'fs/promises';
import * as path from 'path';
import { IndexError } from '../types/index.js';
/**
 * Simple B-Tree implementation for secondary indexes
 * Stores field values as keys and document IDs as values
 */
export class BTree {
    dataDir;
    _indexName;
    order = 50; // Minimum degree
    root;
    filePath;
    isModified = false;
    constructor(dataDir, _indexName) {
        this.dataDir = dataDir;
        this._indexName = _indexName;
        this.filePath = path.join(dataDir, `${this._indexName}.btree`);
        this.root = this.createNode(true);
    }
    /**
     * Initialize the B-Tree (load from disk if exists)
     */
    async initialize() {
        try {
            await fs.mkdir(this.dataDir, { recursive: true });
            if (await this.exists()) {
                await this.load();
            }
            else {
                this.root = this.createNode(true); // Create empty leaf node
                await this.save();
            }
        }
        catch (error) {
            throw new IndexError(`Failed to initialize B-Tree: ${error}`);
        }
    }
    /**
     * Insert a key-value pair
     */
    async insert(key, documentId) {
        if (!this.root) {
            throw new IndexError('B-Tree not initialized');
        }
        try {
            const keyString = this.serializeKey(key);
            // If root is full, split it
            if (this.isFull(this.root)) {
                const newRoot = this.createNode(false);
                newRoot.children = [0]; // Reference to old root (simplified)
                this.splitChild(newRoot, 0);
                this.root = newRoot;
            }
            await this.insertNonFull(this.root, keyString, documentId);
            this.isModified = true;
        }
        catch (error) {
            throw new IndexError(`Failed to insert into B-Tree: ${error}`);
        }
    }
    /**
     * Search for a key and return document IDs
     */
    async search(key) {
        if (!this.root) {
            return [];
        }
        try {
            const keyString = this.serializeKey(key);
            const result = this.searchNode(this.root, keyString);
            return result || [];
        }
        catch (error) {
            throw new IndexError(`Failed to search B-Tree: ${error}`);
        }
    }
    /**
     * Search for keys in a range
     */
    async searchRange(minKey, maxKey) {
        if (!this.root) {
            return [];
        }
        try {
            const minKeyString = this.serializeKey(minKey);
            const maxKeyString = this.serializeKey(maxKey);
            const results = [];
            this.searchRangeInNode(this.root, minKeyString, maxKeyString, results);
            return results;
        }
        catch (error) {
            throw new IndexError(`Failed to search range in B-Tree: ${error}`);
        }
    }
    /**
     * Delete a key-document pair
     */
    async delete(key, documentId) {
        if (!this.root) {
            return false;
        }
        try {
            const keyString = this.serializeKey(key);
            const deleted = this.deleteFromNode(this.root, keyString, documentId);
            if (deleted) {
                this.isModified = true;
            }
            return deleted;
        }
        catch (error) {
            throw new IndexError(`Failed to delete from B-Tree: ${error}`);
        }
    }
    /**
     * Save B-Tree to disk
     */
    async save() {
        if (!this.isModified)
            return;
        try {
            const data = JSON.stringify({
                root: this.root,
                order: this.order,
                version: 1
            });
            await fs.writeFile(this.filePath, data, 'utf8');
            this.isModified = false;
        }
        catch (error) {
            throw new IndexError(`Failed to save B-Tree: ${error}`);
        }
    }
    /**
     * Load B-Tree from disk
     */
    async load() {
        try {
            const data = await fs.readFile(this.filePath, 'utf8');
            const parsed = JSON.parse(data);
            this.root = parsed.root;
            this.order = parsed.order || this.order;
            this.isModified = false;
        }
        catch (error) {
            throw new IndexError(`Failed to load B-Tree: ${error}`);
        }
    }
    /**
     * Check if B-Tree file exists
     */
    async exists() {
        try {
            await fs.access(this.filePath);
            return true;
        }
        catch {
            return false;
        }
    }
    /**
     * Delete the B-Tree file
     */
    async drop() {
        try {
            await fs.unlink(this.filePath);
        }
        catch (error) {
            if (error.code !== 'ENOENT') {
                throw new IndexError(`Failed to drop B-Tree: ${error}`);
            }
        }
    }
    /**
     * Create a new B-Tree node
     */
    createNode(isLeaf) {
        return {
            isLeaf,
            keys: [],
            values: [],
            children: []
        };
    }
    /**
     * Check if a node is full
     */
    isFull(node) {
        return node.keys.length >= 2 * this.order - 1;
    }
    /**
     * Insert into a non-full node
     */
    async insertNonFull(node, key, documentId) {
        let i = node.keys.length - 1;
        if (node.isLeaf) {
            // Find position to insert
            while (i >= 0 && key < node.keys[i]) {
                i--;
            }
            if (i >= 0 && node.keys[i] === key) {
                // Key already exists, add document ID to the list
                const existingValues = node.values[i];
                if (existingValues && !existingValues.includes(documentId)) {
                    existingValues.push(documentId);
                }
            }
            else {
                // Insert new key
                node.keys.splice(i + 1, 0, key);
                node.values.splice(i + 1, 0, [documentId]);
            }
        }
        else {
            // Find child to insert into
            while (i >= 0 && key < node.keys[i]) {
                i--;
            }
            i++;
            // Load child node (simplified - in real implementation, this would load from disk)
            const childNode = this.loadChildNode(node, i);
            if (this.isFull(childNode)) {
                this.splitChild(node, i);
                if (key > node.keys[i]) {
                    i++;
                }
            }
            await this.insertNonFull(this.loadChildNode(node, i), key, documentId);
        }
    }
    /**
     * Split a full child node
     */
    splitChild(parentNode, childIndex) {
        const fullChild = this.loadChildNode(parentNode, childIndex);
        const newChild = this.createNode(fullChild.isLeaf);
        const midIndex = this.order - 1;
        // Move half the keys to new child
        newChild.keys = fullChild.keys.splice(midIndex + 1);
        if (fullChild.isLeaf) {
            // Move corresponding values
            if (fullChild.values && newChild.values) {
                newChild.values = fullChild.values.splice(midIndex + 1);
            }
        }
        else {
            // Move children
            if (fullChild.children && newChild.children) {
                newChild.children = fullChild.children.splice(midIndex + 1);
            }
        }
        // Move middle key up to parent
        const middleKey = fullChild.keys[midIndex];
        fullChild.keys.splice(midIndex);
        if (fullChild.isLeaf && fullChild.values) {
            fullChild.values.splice(midIndex);
        }
        // Insert middle key and new child into parent
        parentNode.keys.splice(childIndex, 0, middleKey);
        if (parentNode.children) {
            parentNode.children.splice(childIndex + 1, 0, this.saveChildNode(newChild));
        }
    }
    /**
     * Search for a key in a node
     */
    searchNode(node, key) {
        let i = 0;
        // Find the key or the child to search
        while (i < node.keys.length && key > node.keys[i]) {
            i++;
        }
        // Key found
        if (i < node.keys.length && key === node.keys[i]) {
            return node.values ? node.values[i] || [] : [];
        }
        // Key not found and this is a leaf
        if (node.isLeaf) {
            return null;
        }
        // Search in child
        const childNode = this.loadChildNode(node, i);
        return this.searchNode(childNode, key);
    }
    /**
     * Search for keys in a range within a node
     */
    searchRangeInNode(node, minKey, maxKey, results) {
        let i = 0;
        // For leaf nodes, check all keys in range
        if (node.isLeaf) {
            for (let j = 0; j < node.keys.length; j++) {
                const key = node.keys[j];
                if (key && key >= minKey && key <= maxKey && node.values && node.values[j]) {
                    results.push({
                        key: this.deserializeKey(key),
                        documentIds: node.values[j] || []
                    });
                }
            }
            return;
        }
        // For internal nodes, recursively search children
        while (i < node.keys.length) {
            const nodeKey = node.keys[i];
            // Search left child if it might contain keys in range
            if (nodeKey && nodeKey > minKey) {
                const leftChild = this.loadChildNode(node, i);
                this.searchRangeInNode(leftChild, minKey, maxKey, results);
            }
            // Include this key if it's in range
            if (nodeKey && nodeKey >= minKey && nodeKey <= maxKey && node.values && node.values[i]) {
                results.push({
                    key: this.deserializeKey(nodeKey),
                    documentIds: node.values[i] || []
                });
            }
            // Stop if we've passed the max key
            if (nodeKey && nodeKey >= maxKey) {
                break;
            }
            i++;
        }
        // Search rightmost child if needed
        if (i < (node.children?.length || 0)) {
            const rightChild = this.loadChildNode(node, i);
            this.searchRangeInNode(rightChild, minKey, maxKey, results);
        }
    }
    /**
     * Delete a key-document pair from a node
     */
    deleteFromNode(node, key, documentId) {
        let i = 0;
        // Find the key
        while (i < node.keys.length && key > node.keys[i]) {
            i++;
        }
        // Key found
        if (i < node.keys.length && key === node.keys[i]) {
            if (node.isLeaf) {
                const docValues = node.values[i];
                if (docValues) {
                    const docIndex = docValues.indexOf(documentId);
                    if (docIndex !== -1) {
                        docValues.splice(docIndex, 1);
                        // If no more documents for this key, remove the key entirely
                        if (docValues.length === 0) {
                            node.keys.splice(i, 1);
                            node.values.splice(i, 1);
                        }
                        return true;
                    }
                }
            }
            return false;
        }
        // Key not found and this is a leaf
        if (node.isLeaf) {
            return false;
        }
        // Search in child
        const childNode = this.loadChildNode(node, i);
        return this.deleteFromNode(childNode, key, documentId);
    }
    /**
     * Simplified child node loading (in real implementation, this would handle disk I/O)
     */
    loadChildNode(_parentNode, _childIndex) {
        // Simplified implementation - in reality, this would load from disk using the child reference
        return this.createNode(true);
    }
    /**
     * Simplified child node saving (in real implementation, this would handle disk I/O)
     */
    saveChildNode(_childNode) {
        // Simplified implementation - in reality, this would save to disk and return file offset
        return 0;
    }
    /**
     * Serialize key to string for storage
     */
    serializeKey(key) {
        if (typeof key === 'string') {
            return key;
        }
        return JSON.stringify(key);
    }
    /**
     * Deserialize key from string
     */
    deserializeKey(keyString) {
        try {
            return JSON.parse(keyString);
        }
        catch {
            return keyString;
        }
    }
    /**
     * Get statistics about the B-Tree
     */
    async getStats() {
        if (!this.root) {
            return { depth: 0, nodeCount: 0, keyCount: 0 };
        }
        let depth = 0;
        let nodeCount = 0;
        let keyCount = 0;
        const traverse = (node, currentDepth) => {
            nodeCount++;
            keyCount += node.keys.length;
            depth = Math.max(depth, currentDepth);
            if (!node.isLeaf) {
                for (let j = 0; j < node.children.length; j++) {
                    const child = this.loadChildNode(node, 0); // Simplified
                    traverse(child, currentDepth + 1);
                }
            }
        };
        traverse(this.root, 1);
        return { depth, nodeCount, keyCount };
    }
}
