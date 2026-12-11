import { shortcutGroups } from '../shell/shortcuts'

export function Keyboard(): React.JSX.Element {
  return (
    <>
      {shortcutGroups().map((group) => (
        <fieldset key={group.title} className="setting">
          <legend>{group.title}</legend>
          <dl className="shortcut-list">
            {group.shortcuts.map((shortcut) => (
              <div key={shortcut.action} className="shortcut-row">
                <dt>{shortcut.action}</dt>
                <dd>
                  {shortcut.keys.map((key) => (
                    <kbd key={key} className="keycap">
                      {key}
                    </kbd>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </fieldset>
      ))}
      <p className="setting-note">
        Everything also has a typed command. Open the command bar and type HELP to list them.
      </p>
    </>
  )
}
