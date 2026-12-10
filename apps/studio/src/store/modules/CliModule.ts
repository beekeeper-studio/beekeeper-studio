import Vue from "vue";
import { Module } from "vuex";
import { State as RootState } from "../index";
import type { ApprovedClientSnapshot } from "@/services/cliServer/types";
import type {
  CliActivityEnded,
  CliActivityStarted,
} from "@/services/cliServer/auditLog";
import { CliError } from "@beekeeperstudio/rpc";
import type { Access } from "@beekeeperstudio/rpc";
import type {
  ActionAnswer,
  ActionRequest,
  ApprovalRequester,
} from "@beekeeperstudio/rpc";

/** One CLI call, as seen through its activity entries. */
export interface CliActivity {
  requestId: string;
  started: CliActivityStarted | null;
  ended: CliActivityEnded | null;
}

/** Older activity is dropped past this, so a busy client cannot grow the store forever. */
const MAX_ACTIVITIES = 1000;

interface ReviewingAction {
  request: ActionRequest;
  resolvers: PromiseWithResolvers<ActionAnswer>;
}

interface State {
  clients: ApprovedClientSnapshot[];
  pendingApproval: ApprovalRequester | null;
  approvalResolvers: PromiseWithResolvers<Access> | null;
  reviewingAction: ReviewingAction | null;
  activities: CliActivity[];
  /** The call an activity tab should select when it next shows. */
  focusedActivity: { clientId: string; requestId: string } | null;
}

export const CliModule: Module<State, RootState> = {
  namespaced: true,
  state: () => ({
    clients: [],
    pendingApproval: null,
    approvalResolvers: null,
    reviewingAction: null,
    activities: [],
    focusedActivity: null,
  }),
  getters: {
    approved(state) {
      return state.clients.length > 0;
    },
    runningCount(state) {
      return state.activities.filter((activity) => !activity.ended).length;
    },
  },
  mutations: {
    setClients(state, clients: ApprovedClientSnapshot[]) {
      state.clients = clients;
    },
    setPendingApproval(
      state,
      pending: {
        requester: ApprovalRequester;
        resolvers: PromiseWithResolvers<Access>;
      } | null,
    ) {
      state.pendingApproval = pending?.requester ?? null;
      state.approvalResolvers = pending?.resolvers ?? null;
    },
    setReviewingAction(state, action: ReviewingAction | null) {
      state.reviewingAction = action;
    },
    activityStarted(state, entry: CliActivityStarted) {
      state.activities.push({
        requestId: entry.requestId,
        started: entry,
        ended: null,
      });
      if (state.activities.length > MAX_ACTIVITIES) {
        state.activities.shift();
      }
    },
    // Running calls stay so the running badge doesn't lose track of them.
    focusActivity(
      state,
      focus: { clientId: string; requestId: string } | null,
    ) {
      state.focusedActivity = focus;
    },
    clearActivities(state, clientId: string) {
      state.activities = state.activities.filter((activity) => {
        const entry = activity.ended ?? activity.started;
        return !activity.ended || entry.clientId !== clientId;
      });
    },
    activityEnded(state, entry: CliActivityEnded) {
      const activity = state.activities.find(
        (a) => a.requestId === entry.requestId,
      );
      if (activity) {
        activity.ended = entry;
        return;
      }
      // Calls refused before they reach a connection only have an end.
      state.activities.push({
        requestId: entry.requestId,
        started: null,
        ended: entry,
      });
      if (state.activities.length > MAX_ACTIVITIES) {
        state.activities.shift();
      }
    },
  },
  actions: {
    async loadClients(context) {
      const clients: ApprovedClientSnapshot[] = await Vue.prototype.$util.send(
        "cliServer/approvedClients",
      );
      context.commit("setClients", clients);
    },
    async approvePending(
      context,
      approval: { access: Access; preset: string },
    ) {
      context.state.approvalResolvers.resolve(approval.access);
      await context.dispatch(
        "settings/save",
        { key: "cliApprovalPreset", value: approval.preset },
        { root: true },
      );
    },
    denyPending(context) {
      context.state.approvalResolvers.reject(
        new CliError("APPROVAL_DENIED", "Approval was denied."),
      );
    },
    allowReviewingAction(context) {
      context.state.reviewingAction.resolvers.resolve({ allowed: true });
    },
    runEditedReviewingAction(context, sql: string) {
      context.state.reviewingAction.resolvers.resolve({
        allowed: true,
        editedSql: sql,
      });
    },
    denyReviewingAction(context) {
      context.state.reviewingAction.resolvers.resolve({ allowed: false });
    },
    async revokeClient(_context, token: string) {
      await Vue.prototype.$util.send("cliServer/revokeClient", { token });
    },
  },
};
