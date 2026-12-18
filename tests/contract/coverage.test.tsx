import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiProvider, COMMAND_REGISTRY, type CommandId } from '@api';
import EditorUI from '../../src/ui-placeholder/index';

describe('Placeholder UI Command Coverage', () => {
  it('renders at least one reachable control with data-testid="cmd-<id>" for every command in COMMAND_REGISTRY', () => {
    render(
      <ApiProvider fixture="loaded-video-small">
        <EditorUI />
      </ApiProvider>
    );

    const allCommands = Object.keys(COMMAND_REGISTRY) as CommandId[];
    const missing: string[] = [];

    for (const cmdId of allCommands) {
      const elements = screen.queryAllByTestId(`cmd-${cmdId}`);
      if (elements.length === 0) {
        missing.push(cmdId);
      }
    }

    expect(missing).toEqual([]);
  });
});
