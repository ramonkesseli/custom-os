import { Gtk } from "astal/gtk4"
import { Variable, bind } from "astal"
import {
  listRecentProjects,
  openProjectInEditor,
  openProjectInTerminal,
  ProjectEntry,
} from "../lib/projects"

export default function ProjectsMenu() {
  const projects = Variable<ProjectEntry[]>([])

  const refresh = () => {
    listRecentProjects().then((list) => projects.set(list))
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

          <box orientation={Gtk.Orientation.VERTICAL} spacing={6}>
            {bind(projects).as((list) =>
              list.length === 0
                ? [<label label="Keine Projekte in ~/Projects gefunden." cssClasses={["card-subtitle"]} />]
                : list.map((proj) => (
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
                  )),
            )}
          </box>
        </box>
      </popover>
    </menubutton>
  )
}
