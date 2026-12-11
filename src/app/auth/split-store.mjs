// Coupled to angular-auth-oidc-client 22.0.3's serialized state; contract tests must track library upgrades.
// Do not use as a production security component.
const ALLOWED = ['authNonce', 'authStateControl', 'codeVerifier', 'storageCodeFlowInProgress'];
const PREFIX = 'axon.oidc.split-transaction.';

export class SplitStore {
  constructor(session) {
    this.session = session;
    this.memory = new Map();
  }
  read(key) {
    const persistent = this.session.getItem(PREFIX + key);
    const transaction = persistent === null ? {} : JSON.parse(persistent);
    if (
      !transaction ||
      Array.isArray(transaction) ||
      typeof transaction !== 'object' ||
      Object.keys(transaction).some((k) => !ALLOWED.includes(k))
    ) {
      throw new Error('Invalid transaction storage');
    }
    const memory = this.memory.get(key);
    if (persistent === null && memory === undefined) return null;
    return JSON.stringify({ ...transaction, ...(memory || {}) });
  }
  write(key, value) {
    const source = JSON.parse(value);
    if (!source || Array.isArray(source) || typeof source !== 'object')
      throw new Error('Invalid OIDC state');
    const transaction = {};
    const memory = {};
    for (const [name, item] of Object.entries(source)) {
      if (ALLOWED.includes(name)) {
        // The library clears authNonce by writing null after validation.
        if (name === 'authNonce' && item === null) continue;
        if (
          name === 'storageCodeFlowInProgress'
            ? typeof item !== 'boolean'
            : typeof item !== 'string'
        ) {
          throw new Error('Invalid transaction field type');
        }
        transaction[name] = item;
      } else {
        memory[name] = item;
      }
    }
    // Fail closed on sessionStorage failure; never fall back to localStorage.
    if (Object.keys(transaction).length)
      this.session.setItem(PREFIX + key, JSON.stringify(transaction));
    else this.session.removeItem(PREFIX + key);
    this.memory.set(key, memory);
  }
  discardMemory() {
    this.memory.clear();
  }
  remove(key) {
    try {
      this.session.removeItem(PREFIX + key);
    } finally {
      this.memory.delete(key);
    }
  }
  clear() {
    try {
      for (let i = this.session.length - 1; i >= 0; i--) {
        const key = this.session.key(i);
        if (key?.startsWith(PREFIX)) this.session.removeItem(key);
      }
    } finally {
      // Anche se sessionStorage fallisce, i dati in memoria vengono rimossi.
      this.memory.clear();
    }
  }
  clearTransaction() {
    for (let i = this.session.length - 1; i >= 0; i--) {
      const key = this.session.key(i);
      if (key?.startsWith(PREFIX)) this.session.removeItem(key);
    }
  }
}
