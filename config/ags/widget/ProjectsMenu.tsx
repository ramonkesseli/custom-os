import { Gtk } from "ags/gtk4"
import { createState, For } from "ags"
import {
  listRecentProjects,
  openProjectInEditor,
  openProjectInTerminal,
  ProjectEntry,
} from "../lib/projects"

export default function ProjectsMenu() {
  const [projects, setProjects] = createState<ProjectEntry[]>([])

  const refresh = () => {
    listRecentProjects().then((list) => setProjects(list))
  }

  refresh()

  return (
    <menubutton cssClasses={["pill"]} onNotifyActive={(self) => self.active && refresh()}>
      <box spacing={6}>
        <label label="󰘦" />
        <label label="Projekte" />
      </box>
      <popover>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={8} widthRequest={300}>
          <box hexpand>
            <label label="Antigravity Workspaces" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
            <button cssClasses={["copy-btn"]} onClicked={refresh}>
              <label label="↻" />
            </button>
          </box>

          <label
            visible={projects((list) => list.length === 0)}
            label="Keine Projekte in ~/Projects gefunden."
            cssClasses={["card-subtitle"]}
            halign={Gtk.Align.START}
          />

          <box orientation={Gtk.Orientation.VERTICAL} spacing={6}>
            <For each={projects}>
              {(proj) => (
                <box cssClasses={["list-row"]} spacing={8}>
                  <button
                    hexpand
                    cssClasses={["flat"]}
                    onClicked={() => openProjectInEditor(proj.path)}
                  >
                    <box orientation={Gtk.Orientation.VERTICAL} halign={Gtk.Align.START}>
                      <label label={proj.name} halign={Gtk.Align.START} />
                      <label
                        label={proj.branch ? `⎇ ${proj.branch}` : proj.path}
                        cssClasses={["card-subtitle"]}
                        halign={Gtk.Align.START}
                      />
                    </box>
                  </button>
                  <button
                    cssClasses={["copy-btn"]}
                    tooltipText="Im Terminal öffnen"
                    onClicked={() => openProjectInTerminal(proj.path)}
                  >
                    <label label="" />
                  </button>
                </box>
              )}
            </For>
          </box>
        </box>
      </popover>
    </menubutton>
  )
}
