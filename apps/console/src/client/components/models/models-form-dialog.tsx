import type { ReactNode } from "react";

import { ModalDialog } from "../ui/modal-dialog";

export function ModelsFormDialog(props: {
  readonly open: boolean;
  readonly title: string;
  readonly description?: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly footer: ReactNode;
  readonly testId?: string;
}) {
  if (!props.open) {
    return null;
  }

  return (
    <ModalDialog
      open
      title={props.title}
      description={props.description}
      onClose={props.onClose}
      className="dialog-panel models-form-dialog"
      testId={props.testId}
    >
      <div className="models-form-dialog-body">{props.children}</div>
      <div className="models-form-dialog-footer">{props.footer}</div>
    </ModalDialog>
  );
}
