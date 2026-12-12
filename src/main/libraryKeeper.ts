import { libraryNameProblem, macroStepsProblem } from '../shared/commands'
import { checkItemShape, type LibraryItem, type NewLibraryItem } from '../shared/library'

// The main process's side of the Library, without Electron so it can be tested: it checks what
// windows (and, through them, Claude's proposals) ask to save, and hands every window the list.

// The services worker's Library methods.
export interface LibraryStore {
  items(): Promise<LibraryItem[]>
  add(item: NewLibraryItem): Promise<LibraryItem[]>
  update(id: string, item: NewLibraryItem): Promise<LibraryItem[]>
  remove(id: string): Promise<LibraryItem[]>
}

export class LibraryKeeper {
  private current: LibraryItem[] = []

  constructor(
    private readonly store: LibraryStore,
    private readonly out: (items: LibraryItem[]) => void
  ) {}

  get items(): LibraryItem[] {
    return this.current
  }

  async load(): Promise<void> {
    this.apply(await this.store.items())
  }

  // null once saved, otherwise why not.
  async add(input: unknown): Promise<string | null> {
    const item = this.check(input)
    if (typeof item === 'string') return item
    this.apply(await this.store.add(item))
    return null
  }

  async update(id: unknown, input: unknown): Promise<string | null> {
    if (typeof id !== 'string' || !this.current.some((i) => i.id === id)) {
      return 'That item is no longer in the Library'
    }
    const item = this.check(input, id)
    if (typeof item === 'string') return item
    this.apply(await this.store.update(id, item))
    return null
  }

  async remove(id: unknown): Promise<void> {
    if (typeof id !== 'string') throw new Error('Not a library item')
    this.apply(await this.store.remove(id))
  }

  private check(input: unknown, ownId?: string): NewLibraryItem | string {
    const item = checkItemShape(input)
    if (typeof item === 'string') return item
    const problem =
      libraryNameProblem(item.name, this.current, ownId) ??
      (item.kind === 'macro' ? macroStepsProblem(item.steps, item.params, this.current) : null)
    return problem ?? item
  }

  private apply(items: LibraryItem[]): void {
    this.current = items
    this.out(items)
  }
}
