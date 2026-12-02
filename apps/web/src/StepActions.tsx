import type { PluginStepAction, StepActionContext } from './plugin';

// The plugins' step actions (WebPlugin.stepActions), handed over by plugins.ts once it has collected them: this file
// does not import plugins.ts, which imports the plugins, which import the plugin contract.
let actions: readonly PluginStepAction[] = [];
export function registerStepActions(list: readonly PluginStepAction[]) {
  actions = list;
}

/** Whether an installed plugin does this action (else the step is done by hand, "Erledigt"). */
export function hasStepAction(id: string | null | undefined): boolean {
  return !!id && actions.some((a) => a.id === id);
}

/** The button of the plugin that does a step's action; nothing when no installed plugin offers it. */
export function StepAction(ctx: StepActionContext) {
  const action = actions.find((a) => a.id === ctx.action);
  return action ? <>{action.render(ctx)}</> : null;
}
