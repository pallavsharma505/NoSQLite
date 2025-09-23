/**
 * Query planner determines the optimal execution strategy for queries
 */
export class QueryPlanner {
    indexManager;
    documentStorage;
    constructor(indexManager, documentStorage) {
        this.indexManager = indexManager;
        this.documentStorage = documentStorage;
    }
    /**
     * Create an execution plan for a query
     */
    createPlan(filter, options = {}) {
        const steps = [];
        let estimatedCost = 0;
        let planType = 'FULL_SCAN';
        // Check if we can use an index
        const indexStrategy = this.indexManager.getBestIndexForQuery(filter);
        if (indexStrategy) {
            if (indexStrategy.isRange) {
                planType = 'INDEX_RANGE_SCAN';
                steps.push({
                    type: 'INDEX_RANGE_SCAN',
                    indexName: indexStrategy.indexName,
                    field: indexStrategy.field,
                    value: indexStrategy.value,
                    estimatedCost: 10 // Much lower cost than full scan
                });
            }
            else {
                planType = 'INDEX_SCAN';
                steps.push({
                    type: 'INDEX_SCAN',
                    indexName: indexStrategy.indexName,
                    field: indexStrategy.field,
                    value: indexStrategy.value,
                    estimatedCost: 5 // Lowest cost for exact matches
                });
            }
        }
        else {
            // No suitable index found, must do full scan
            steps.push({
                type: 'FULL_SCAN',
                estimatedCost: 1000 // High cost for full scan
            });
        }
        // Add filtering step if needed
        const filterFields = Object.keys(filter);
        const indexedField = indexStrategy?.field;
        const remainingFields = filterFields.filter(field => field !== indexedField);
        if (remainingFields.length > 0) {
            steps.push({
                type: 'FILTER',
                filter: this.createRemainingFilter(filter, indexedField),
                estimatedCost: 1 // Low cost per document
            });
        }
        // Add sorting step if needed
        if (options.sort) {
            steps.push({
                type: 'SORT',
                sortOptions: options.sort,
                estimatedCost: 50 // Moderate cost for sorting
            });
        }
        // Add limit step if needed
        if (options.limit !== undefined) {
            steps.push({
                type: 'LIMIT',
                limit: options.limit,
                skip: options.skip || 0,
                estimatedCost: 1 // Very low cost for limiting
            });
        }
        // Calculate total estimated cost
        estimatedCost = steps.reduce((total, step) => total + step.estimatedCost, 0);
        return {
            type: planType,
            steps,
            estimatedCost
        };
    }
    /**
     * Execute a query plan
     */
    async executePlan(plan, filter, _options = {}) {
        let documentIds = [];
        let documents = [];
        // Execute steps in order
        for (const step of plan.steps) {
            switch (step.type) {
                case 'INDEX_SCAN':
                    documentIds = await this.executeIndexScan(step);
                    break;
                case 'INDEX_RANGE_SCAN':
                    documentIds = await this.executeIndexRangeScan(step);
                    break;
                case 'FULL_SCAN':
                    documents = await this.executeFullScan();
                    break;
                case 'FILTER':
                    if (documents.length > 0) {
                        documents = this.applyFilter(documents, step.filter || filter);
                    }
                    else if (documentIds.length > 0) {
                        // Convert document IDs to documents and filter
                        const docs = await this.getDocumentsByIds(documentIds);
                        documents = this.applyFilter(docs, step.filter || filter);
                        documentIds = [];
                    }
                    break;
                case 'SORT':
                    if (documents.length === 0 && documentIds.length > 0) {
                        documents = await this.getDocumentsByIds(documentIds);
                        documentIds = [];
                    }
                    documents = this.applySort(documents, step.sortOptions);
                    break;
                case 'LIMIT':
                    if (documents.length === 0 && documentIds.length > 0) {
                        documents = await this.getDocumentsByIds(documentIds);
                        documentIds = [];
                    }
                    documents = this.applyLimit(documents, step.limit, step.skip);
                    break;
            }
        }
        // Convert remaining document IDs to documents if needed
        if (documents.length === 0 && documentIds.length > 0) {
            documents = await this.getDocumentsByIds(documentIds);
        }
        return documents;
    }
    /**
     * Execute index scan step
     */
    async executeIndexScan(step) {
        if (!step.indexName || !step.value) {
            throw new Error('Invalid index scan step');
        }
        if (Array.isArray(step.value)) {
            // Handle $in queries
            const allIds = [];
            for (const value of step.value) {
                const ids = await this.indexManager.findByIndex(step.indexName, value);
                allIds.push(...ids);
            }
            return [...new Set(allIds)]; // Remove duplicates
        }
        else {
            return await this.indexManager.findByIndex(step.indexName, step.value);
        }
    }
    /**
     * Execute index range scan step
     */
    async executeIndexRangeScan(step) {
        if (!step.indexName || !step.value) {
            throw new Error('Invalid index range scan step');
        }
        const rangeValue = step.value;
        let minValue = rangeValue.$gte || rangeValue.$gt;
        let maxValue = rangeValue.$lte || rangeValue.$lt;
        // Handle unbounded ranges
        if (minValue === undefined) {
            minValue = null;
        }
        if (maxValue === undefined) {
            maxValue = null;
        }
        const documentIds = await this.indexManager.findByIndexRange(step.indexName, minValue, maxValue);
        // Filter out exact boundary matches for $gt and $lt
        if (rangeValue.$gt !== undefined || rangeValue.$lt !== undefined) {
            const filteredIds = [];
            const documents = await this.getDocumentsByIds(documentIds);
            for (const doc of documents) {
                const fieldValue = this.getNestedValue(doc, step.field);
                let include = true;
                if (rangeValue.$gt !== undefined && fieldValue <= rangeValue.$gt) {
                    include = false;
                }
                if (rangeValue.$lt !== undefined && fieldValue >= rangeValue.$lt) {
                    include = false;
                }
                if (include) {
                    filteredIds.push(doc._id);
                }
            }
            return filteredIds;
        }
        return documentIds;
    }
    /**
     * Execute full scan step
     */
    async executeFullScan() {
        // For now, get all documents from storage engine
        // In a real implementation, this would iterate through all SSTables and memtable
        const documents = [];
        // This is a simplified implementation
        // In practice, you'd iterate through memtable and all SSTables
        console.log('Warning: Full scan not fully implemented - using empty result set');
        return documents;
    }
    /**
     * Apply filter to documents
     */
    applyFilter(documents, filter) {
        return documents.filter(doc => this.matchesFilter(doc, filter));
    }
    /**
     * Apply sort to documents
     */
    applySort(documents, sortOptions = {}) {
        if (Object.keys(sortOptions).length === 0) {
            return documents;
        }
        return documents.sort((a, b) => {
            for (const [field, direction] of Object.entries(sortOptions)) {
                const aValue = this.getNestedValue(a, field);
                const bValue = this.getNestedValue(b, field);
                const comparison = this.compareValues(aValue, bValue);
                if (comparison !== 0) {
                    return direction === 1 ? comparison : -comparison;
                }
            }
            return 0;
        });
    }
    /**
     * Apply limit and skip to documents
     */
    applyLimit(documents, limit, skip = 0) {
        const start = Math.max(0, skip);
        const end = start + limit;
        return documents.slice(start, end);
    }
    /**
     * Check if document matches filter
     */
    matchesFilter(document, filter) {
        for (const [field, condition] of Object.entries(filter)) {
            const value = this.getNestedValue(document, field);
            if (!this.matchesCondition(value, condition)) {
                return false;
            }
        }
        return true;
    }
    /**
     * Check if value matches condition
     */
    matchesCondition(value, condition) {
        if (condition && typeof condition === 'object' && !Array.isArray(condition)) {
            // Handle query operators
            for (const [operator, operand] of Object.entries(condition)) {
                switch (operator) {
                    case '$eq':
                        if (value !== operand)
                            return false;
                        break;
                    case '$ne':
                        if (value === operand)
                            return false;
                        break;
                    case '$gt':
                        if (this.compareValues(value, operand) <= 0)
                            return false;
                        break;
                    case '$gte':
                        if (this.compareValues(value, operand) < 0)
                            return false;
                        break;
                    case '$lt':
                        if (this.compareValues(value, operand) >= 0)
                            return false;
                        break;
                    case '$lte':
                        if (this.compareValues(value, operand) > 0)
                            return false;
                        break;
                    case '$in':
                        if (!Array.isArray(operand) || !operand.includes(value))
                            return false;
                        break;
                    case '$nin':
                        if (!Array.isArray(operand) || operand.includes(value))
                            return false;
                        break;
                    case '$exists':
                        if ((value !== undefined) !== operand)
                            return false;
                        break;
                    case '$regex':
                        if (typeof value !== 'string' || typeof operand !== 'string' || !new RegExp(operand).test(value))
                            return false;
                        break;
                    default:
                        throw new Error(`Unsupported query operator: ${operator}`);
                }
            }
        }
        else {
            // Direct equality comparison
            if (value !== condition)
                return false;
        }
        return true;
    }
    /**
     * Compare two values for sorting
     */
    compareValues(a, b) {
        if (a === b)
            return 0;
        if (a == null && b != null)
            return -1;
        if (a != null && b == null)
            return 1;
        if (typeof a !== typeof b) {
            return typeof a < typeof b ? -1 : 1;
        }
        return a < b ? -1 : 1;
    }
    /**
     * Get nested value from document
     */
    getNestedValue(obj, path) {
        const parts = path.split('.');
        let current = obj;
        for (const part of parts) {
            if (current && typeof current === 'object' && part in current) {
                current = current[part];
            }
            else {
                return undefined;
            }
        }
        return current;
    }
    /**
     * Get documents by their IDs
     */
    async getDocumentsByIds(documentIds) {
        const documents = [];
        for (const id of documentIds) {
            try {
                const doc = await this.documentStorage.get(id);
                if (doc) {
                    documents.push(doc);
                }
            }
            catch (error) {
                console.error(`Failed to get document ${id}:`, error);
            }
        }
        return documents;
    }
    /**
     * Create filter for remaining fields after index usage
     */
    createRemainingFilter(originalFilter, usedField) {
        if (!usedField) {
            return originalFilter;
        }
        const remainingFilter = {};
        for (const [field, condition] of Object.entries(originalFilter)) {
            if (field !== usedField) {
                remainingFilter[field] = condition;
            }
        }
        return remainingFilter;
    }
}
