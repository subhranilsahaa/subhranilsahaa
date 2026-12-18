import React from 'react';
import {
  COMMAND_REGISTRY,
  dispatch,
  useCanCommand,
  type Command,
  type CommandId,
} from '@api';
import { touchTargetStyle } from './styles';

export interface CmdButtonProps {
  id: CommandId;
  args?: Record<string, unknown>;
  label?: string;
  onResult?: (msg: string) => void;
}

export function CmdButton({
  id,
  args,
  label,
  onResult,
}: CmdButtonProps): React.ReactElement {
  const status = useCanCommand(id, args);
  const meta = COMMAND_REGISTRY[id];
  const displayLabel = label ?? meta.label;

  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', gap: '2px' }}>
      <button
        type="button"
        data-testid={`cmd-${id}`}
        disabled={!status.enabled}
        title={status.enabled ? meta.effect : status.reason}
        style={touchTargetStyle}
        onClick={async () => {
          const res = await dispatch({ id, args } as Command);
          if (!res.ok) {
            onResult?.(`${id} error: ${res.message}`);
          } else {
            onResult?.(`${id}: ok`);
          }
        }}
      >
        {displayLabel}
      </button>
      {!status.enabled && status.reason ? (
        <small data-testid={`reason-${id}`} style={{ fontSize: '12px', color: '#b91c1c' }}>
          {status.reason}
        </small>
      ) : null}
    </span>
  );
}
