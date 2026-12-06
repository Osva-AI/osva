import { forwardRef, type ReactNode, type Ref } from "react";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";

import { AdvancedSettingsDisclosure } from "./advanced-settings-disclosure";

export function ModelResourceDetailPage(props: {
  readonly children: ReactNode;
}) {
  return (
    <div className="models-resource-detail-page page-stack">
      {props.children}
    </div>
  );
}

export function ModelResourceBreadcrumb(props: {
  readonly parentLabel: string;
  readonly parentTo: string;
  readonly currentLabel: string;
}) {
  return (
    <nav className="models-resource-breadcrumb" aria-label="Breadcrumb">
      <Link to={props.parentTo} className="models-resource-breadcrumb-link">
        {props.parentLabel}
      </Link>
      <ChevronRight
        size={14}
        strokeWidth={2}
        className="models-resource-breadcrumb-sep"
        aria-hidden="true"
      />
      <span className="models-resource-breadcrumb-current" aria-current="page">
        {props.currentLabel}
      </span>
    </nav>
  );
}

export function ModelResourceHeader(props: {
  readonly breadcrumb?: ReactNode;
  readonly logo?: ReactNode;
  readonly title: string;
  readonly statusBadge: ReactNode;
  readonly subtitle?: ReactNode;
  readonly primaryAction?: ReactNode;
  readonly secondaryAction?: ReactNode;
  readonly menu?: ReactNode;
}) {
  return (
    <header className="models-resource-header panel">
      {props.breadcrumb !== undefined ? (
        <div className="models-resource-header-breadcrumb">
          {props.breadcrumb}
        </div>
      ) : null}
      <div className="models-resource-header-main">
        <div className="models-resource-header-identity">
          {props.logo}
          <div className="models-resource-header-copy">
            <div className="models-resource-header-title-row">
              <h1 className="models-resource-header-title">{props.title}</h1>
              {props.statusBadge}
            </div>
            {props.subtitle !== undefined ? (
              <p className="models-resource-header-subtitle muted">
                {props.subtitle}
              </p>
            ) : null}
          </div>
        </div>
        <div className="models-resource-header-actions">
          {props.secondaryAction}
          {props.primaryAction}
          {props.menu}
        </div>
      </div>
    </header>
  );
}

export type ModelResourceMetadataItem = {
  readonly label: string;
  readonly value: ReactNode;
};

export function ModelResourceMetadataGrid(props: {
  readonly items: readonly ModelResourceMetadataItem[];
}) {
  return (
    <dl className="models-resource-metadata-grid">
      {props.items.map((item) => (
        <div key={item.label} className="models-resource-metadata-item">
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export const ModelResourceDetailCard = forwardRef(
  function ModelResourceDetailCard(
    props: {
      readonly icon: ReactNode;
      readonly title: string;
      readonly description?: string;
      readonly children: ReactNode;
      readonly id?: string;
      readonly tabIndex?: number;
    },
    ref: Ref<HTMLElement>,
  ) {
    return (
      <section
        ref={ref}
        className="models-resource-detail-card panel"
        id={props.id}
        tabIndex={props.tabIndex}
        aria-labelledby={`${props.title}-heading`}
      >
        <ModelResourceDetailCardHead
          icon={props.icon}
          title={props.title}
          description={props.description}
        />
        <div className="models-resource-detail-card-body">{props.children}</div>
      </section>
    );
  },
);

function ModelResourceDetailCardHead(props: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly description?: string;
}) {
  const headingId = `${props.title}-heading`;
  return (
    <div className="models-resource-detail-card-head">
      <span className="models-resource-detail-card-icon" aria-hidden="true">
        {props.icon}
      </span>
      <div>
        <h2 id={headingId} className="models-resource-detail-card-title">
          {props.title}
        </h2>
        {props.description !== undefined ? (
          <p className="models-resource-detail-card-description muted">
            {props.description}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function ModelResourceAdvancedDetails(props: {
  readonly children: ReactNode;
}) {
  return (
    <AdvancedSettingsDisclosure
      className="models-resource-advanced-details panel"
      label="Advanced details"
      description="Technical identifiers and metadata"
    >
      {props.children}
    </AdvancedSettingsDisclosure>
  );
}
