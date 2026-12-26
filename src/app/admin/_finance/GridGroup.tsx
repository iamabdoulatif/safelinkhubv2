"use client";

import { Component, createContext, createRef, useContext, useId, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { measureRows, moveRows } from "./gridMotion";

type Props = { shown: number; view: string; label: string; children: ReactNode };
type State = { view: string; closed: Set<string> };
type Snapshot = ReturnType<typeof measureRows> | null;
const Groups = createContext<{ closed: Set<string>; toggle: (id: string) => void } | null>(null);

// getSnapshotBeforeUpdate mesure l'ancien DOM juste avant le rendu des
// nouvelles lignes, y compris lorsque la navigation vient du serveur.
export class GridViewport extends Component<Props, State, Snapshot> {
  state: State = { view: this.props.view, closed: new Set() };
  private region = createRef<HTMLDivElement>();
  private reduced?: MediaQueryList;

  static getDerivedStateFromProps({ view }: Props, state: State) {
    return view === state.view ? null : { view, closed: new Set<string>() };
  }

  private toggle = (id: string) => {
    this.setState((state) => {
      const closed = new Set(state.closed);
      if (closed.has(id)) closed.delete(id);
      else closed.add(id);
      return { closed };
    });
  };

  private stopMotion = () => {
    for (const animation of this.region.current?.getAnimations?.({ subtree: true }) ?? []) {
      if (animation.id === "finance-row" || this.reduced?.matches) animation.cancel();
    }
  };

  componentDidMount() {
    this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.reduced.addEventListener("change", this.stopMotion);
  }

  componentWillUnmount() {
    this.reduced?.removeEventListener("change", this.stopMotion);
  }

  getSnapshotBeforeUpdate(prev: Props, state: State): Snapshot {
    const region = this.region.current;
    if (!region?.animate || !region.getAnimations || this.reduced?.matches) return null;
    if (prev.view === this.props.view && prev.shown === this.props.shown && state.closed === this.state.closed) return null;
    return measureRows(region);
  }

  componentDidUpdate(prev: Props, _state: State, before?: Snapshot) {
    if (!before || !this.region.current || this.reduced?.matches) return;
    // En cas de clics rapides on repart de la position réellement affichée.
    this.stopMotion();
    moveRows(this.region.current, before, prev.view !== this.props.view);
  }

  render() {
    return (
      <Groups.Provider value={{ closed: this.state.closed, toggle: this.toggle }}>
        <div key={this.props.view} ref={this.region} role="region" aria-label={this.props.label} tabIndex={0}
          className="overflow-auto scroll-pt-12 border-y border-line focus-visible:outline-offset-[-2px]! @2xl:max-h-[65vh]">
          {this.props.children}
        </div>
      </Groups.Provider>
    );
  }
}

export default function GridGroup({ columns, name, count, total, children }: {
  columns: number;
  name: string;
  count: string;
  total: string;
  children: ReactNode;
}) {
  const id = useId();
  const groups = useContext(Groups)!;
  const open = !groups.closed.has(id);
  return (
    <>
      <tbody role="rowgroup" className="block @2xl:table-row-group">
        <tr role="row" className="block @2xl:table-row">
          <th scope="row" colSpan={columns} className="block p-0 @2xl:table-cell">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={id}
              id={id + "-toggle"}
              onClick={() => groups.toggle(id)}
              className="group flex min-h-11 w-full flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-clay px-4 py-2 text-left text-sm hover:bg-line focus-visible:outline-offset-[-3px]! motion-safe:transition-colors"
            >
              <span className="grid size-6 shrink-0 place-items-center rounded-full group-hover:bg-paper group-focus-visible:bg-paper motion-safe:transition-colors motion-safe:duration-150">
                <ChevronRight aria-hidden="true"
                  className={`size-4 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out motion-reduce:transition-none ${open ? "rotate-90" : ""}`} />
              </span>
              <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{name}</span>
              <span className="text-xs font-medium text-ink-soft tabular-nums">{count}</span>
              <span className="ml-auto font-semibold tabular-nums">{total}</span>
            </button>
          </th>
        </tr>
      </tbody>
      <tbody role="rowgroup" id={id} aria-labelledby={id + "-toggle"} hidden={!open}
        className={open ? "block @2xl:table-row-group" : "hidden"}>
        {children}
      </tbody>
    </>
  );
}
