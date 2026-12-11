export class SplitStore {
  constructor(session: Storage);
  read(key: string): string | null;
  write(key: string, value: string): void;
  discardMemory(): void;
  remove(key: string): void;
  clear(): void;
  clearTransaction(): void;
}
