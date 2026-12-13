import Vue from "vue";
import { Module } from "vuex";
import { State as RootState } from "../index";
import type { ApprovedClientSnapshot } from "@/services/cliServer/types";
import type {
  CliActivityEnded,
  CliActivityStarted,
} from "@/services/cliServer/auditLog";
import type { JSONRPCID } from "json-rpc-2.0";
import type { Access } from "@beekeeperstudio/client";
import type {
  ActionAnswer,
  ActionRequest,
  ApprovalRequester,
} from "@beekeeperstudio/client";

/** One CLI call, as seen through its activity entries. */
export interface CliActivity {
  requestId: JSONRPCID;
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
  focusedActivity: { clientId: string; requestId: JSONRPCID } | null;
  bksCommandPath: string | null;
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
    bksCommandPath: null,
  }),
  getters: {
    approved(state) {
      return state.clients.length > 0;
    },
    bksInstalled(state) {
      return state.bksCommandPath !== null;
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
    setBksCommandPath(state, bksCommandPath: string | null) {
      state.bksCommandPath = bksCommandPath;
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
      focus: { clientId: string; requestId: JSONRPCID } | null,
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
    async init(context) {
      try {
        const bksCommandPath = await Vue.prototype.$util.send("cli/which", {
          toolName: "bks",
        });
        context.commit("setBksCommandPath", bksCommandPath);
      } catch {
        context.commit("setBksCommandPath", null);
      }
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
      context.state.approvalResolvers.reject();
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
