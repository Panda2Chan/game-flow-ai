import { PipelineStateMachine } from './pipeline-state-machine';

describe('PipelineStateMachine', () => {
  const machine = new PipelineStateMachine();

  it('allows the queued, running and successful stage lifecycle', () => {
    expect(machine.transitionStage('PENDING', 'QUEUED')).toBe('QUEUED');
    expect(machine.transitionStage('QUEUED', 'RUNNING')).toBe('RUNNING');
    expect(machine.transitionStage('RUNNING', 'SUCCEEDED')).toBe('SUCCEEDED');
  });

  it('allows bounded retry and cooperative cancellation transitions', () => {
    expect(machine.transitionStage('RUNNING', 'RETRY_WAIT')).toBe('RETRY_WAIT');
    expect(machine.transitionStage('RETRY_WAIT', 'QUEUED')).toBe('QUEUED');
    expect(machine.transitionStage('PENDING', 'CANCELLED')).toBe('CANCELLED');
    expect(machine.transitionStage('RUNNING', 'CANCELLED')).toBe('CANCELLED');
  });

  it('rejects illegal and terminal stage transitions', () => {
    expect(() => machine.transitionStage('PENDING', 'SUCCEEDED')).toThrow(/PENDING -> SUCCEEDED/);
    expect(() => machine.transitionStage('SUCCEEDED', 'RUNNING')).toThrow(/SUCCEEDED -> RUNNING/);
  });

  it('only accepts skipped dependencies when the stage explicitly allows them', () => {
    expect(machine.canUnlock(['SUCCEEDED', 'SKIPPED'])).toBe(false);
    expect(machine.canUnlock(['SUCCEEDED', 'SKIPPED'], { allowSkipped: true })).toBe(true);
    expect(machine.canUnlock(['SUCCEEDED', 'RUNNING'])).toBe(false);
    expect(machine.canUnlock(['SUCCEEDED', 'FAILED'])).toBe(false);
  });

  it('aggregates independent variants into partial success', () => {
    expect(machine.aggregateRun(['SUCCEEDED', 'FAILED'])).toBe('PARTIALLY_SUCCEEDED');
    expect(machine.aggregateRun(['SUCCEEDED', 'SUCCEEDED'])).toBe('SUCCEEDED');
    expect(machine.aggregateRun(['FAILED', 'BLOCKED'])).toBe('FAILED');
  });

  it('keeps cancellation and active work explicit', () => {
    expect(machine.aggregateRun(['CANCELLED', 'CANCELLED'])).toBe('CANCELLED');
    expect(machine.aggregateRun(['SUCCEEDED', 'RUNNING'])).toBe('RUNNING');
    expect(machine.aggregateRun([])).toBe('PENDING');
  });
});
