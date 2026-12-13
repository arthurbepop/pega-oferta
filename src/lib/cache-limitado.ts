/**
 * Cache em memoria com limite maximo (eviction LRU) e expiracao opcional por TTL.
 * Evita vazamentos de RAM em processos rodando 24/7 sem adicionar dependencias externas.
 */
export class CacheLimitado<K, V> {
  private readonly mapa = new Map<K, { valor: V; expiraEm: number }>();
  private readonly maxItens: number;
  private readonly ttlMs: number;

  constructor(maxItens: number, ttlMs = 0) {
    this.maxItens = Math.max(1, maxItens);
    this.ttlMs = Math.max(0, ttlMs);
  }

  private expirou(expiraEm: number, agora: number): boolean {
    return expiraEm > 0 && agora >= expiraEm;
  }

  private podarExpirados(agora: number): void {
    if (this.ttlMs <= 0) return;
    for (const [k, item] of this.mapa) {
      if (this.expirou(item.expiraEm, agora)) this.mapa.delete(k);
    }
  }

  get(chave: K): V | undefined {
    const item = this.mapa.get(chave);
    if (!item) return undefined;
    const agora = Date.now();
    if (this.expirou(item.expiraEm, agora)) {
      this.mapa.delete(chave);
      return undefined;
    }
    // Atualiza ordem LRU (move para o final do Map)
    this.mapa.delete(chave);
    this.mapa.set(chave, item);
    return item.valor;
  }

  has(chave: K): boolean {
    return this.get(chave) !== undefined;
  }

  set(chave: K, valor: V): this {
    const agora = Date.now();
    const expiraEm = this.ttlMs > 0 ? agora + this.ttlMs : 0;
    if (this.mapa.has(chave)) this.mapa.delete(chave);
    this.mapa.set(chave, { valor, expiraEm });

    if (this.mapa.size > this.maxItens) {
      this.podarExpirados(agora);
      while (this.mapa.size > this.maxItens) {
        const maisAntiga = this.mapa.keys().next().value;
        if (maisAntiga === undefined) break;
        this.mapa.delete(maisAntiga);
      }
    }
    return this;
  }

  delete(chave: K): boolean {
    return this.mapa.delete(chave);
  }

  clear(): void {
    this.mapa.clear();
  }

  get size(): number {
    if (this.ttlMs > 0) this.podarExpirados(Date.now());
    return this.mapa.size;
  }
}

/** Conjunto (Set) em memoria com limite maximo (LRU) e TTL opcional. */
export class ConjuntoLimitado<T> {
  private readonly cache: CacheLimitado<T, true>;

  constructor(maxItens: number, ttlMs = 0) {
    this.cache = new CacheLimitado<T, true>(maxItens, ttlMs);
  }

  add(valor: T): this {
    this.cache.set(valor, true);
    return this;
  }

  has(valor: T): boolean {
    return this.cache.has(valor);
  }

  delete(valor: T): boolean {
    return this.cache.delete(valor);
  }

  clear(): void {
    this.cache.clear();
  }

  get size(): number {
    return this.cache.size;
  }
}
