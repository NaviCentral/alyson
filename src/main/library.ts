import { ipcMain } from 'electron'
import { toWindows } from './channels'
import { LibraryKeeper } from './libraryKeeper'
import { call } from './services'

const keeper = new LibraryKeeper(
  {
    items: () => call('libraryItems'),
    add: (item) => call('addLibraryItem', item),
    update: (id, item) => call('updateLibraryItem', id, item),
    remove: (id) => call('deleteLibraryItem', id)
  },
  (items) => toWindows('library:items', items)
)

export function startLibrary(): void {
  ipcMain.handle('library:items', () => keeper.items)
  ipcMain.handle('library:add', (_, item: unknown) => keeper.add(item))
  ipcMain.handle('library:update', (_, id: unknown, item: unknown) => keeper.update(id, item))
  ipcMain.handle('library:remove', (_, id: unknown) => keeper.remove(id))
  void keeper.load().catch(console.error)
}
