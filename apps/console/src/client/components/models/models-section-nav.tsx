import { Link, useLocation } from "react-router-dom";

export type ModelsSectionNavActive = "profiles" | "connections";

const TABS: ReadonlyArray<{
  readonly id: ModelsSectionNavActive;
  readonly label: string;
  readonly to: string;
}> = [
  { id: "profiles", label: "Models", to: "/models" },
  {
    id: "connections",
    label: "Provider connections",
    to: "/models/connections",
  },
];

export function ModelsSectionNav(props: {
  readonly active: ModelsSectionNavActive;
}) {
  const location = useLocation();

  return (
    <nav
      className="models-section-tabs"
      aria-label="Models views"
      data-testid="models-section-nav"
    >
      <ul className="models-section-tabs-list" role="tablist">
        {TABS.map((tab) => {
          const isActive = tab.id === props.active;
          return (
            <li key={tab.id} role="presentation">
              {isActive ? (
                <span
                  className="models-section-tab is-active"
                  role="tab"
                  aria-selected="true"
                  aria-current="page"
                  id={`models-tab-${tab.id}`}
                >
                  {tab.label}
                </span>
              ) : (
                <Link
                  className="models-section-tab"
                  role="tab"
                  aria-selected="false"
                  id={`models-tab-${tab.id}`}
                  to={tab.to}
                  state={{ from: location.pathname }}
                >
                  {tab.label}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
