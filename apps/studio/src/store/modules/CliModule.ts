import Vue from "vue";
import { Module } from "vuex";
import { State as RootState } from "../index";
import type { CliClientSnapshot } from "@/services/cliServer/types";
import type {
  CliActivityEnded,
  CliActivityStarted,
} from "@/services/cliServer/auditLog";
import type { JSONRPCID } from "json-rpc-2.0";
import type { RequestContext } from "@beekeeperstudio/rpc";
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

export interface ReviewingAction {
  request: ActionRequest;
  resolvers: PromiseWithResolvers<ActionAnswer>;
}

interface State {
  clients: CliClientSnapshot[];
  pendingApproval: ApprovalRequester | null;
  approvalResolvers: PromiseWithResolvers<Access> | null;
  /** Queries waiting for the user to allow or deny them. */
  pendingActions: ReviewingAction[];
  reviewingAction: ReviewingAction | null;
  activities: CliActivity[];
  /** The latest call refused for lack of permission. */
  lastRejected: CliActivityEnded | null;
  /** The call an activity tab should select when it next shows. */
  focusedActivity: { clientId: string; requestId: JSONRPCID } | null;
}

export const CliModule: Module<State, RootState> = {
  namespaced: true,
  state: () => ({
    clients: [],
    pendingApproval: null,
    approvalResolvers: null,
    pendingActions: [],
    reviewingAction: null,
    activities: [],
    lastRejected: null,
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
    setClients(state, clients: CliClientSnapshot[]) {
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
    addPendingAction(state, action: ReviewingAction) {
      state.pendingActions = [...state.pendingActions, action];
    },
    removePendingAction(state, action: ReviewingAction) {
      state.pendingActions = state.pendingActions.filter((a) => a !== action);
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
      if (["NOT_PERMITTED", "READ_ONLY"].includes(entry.error?.code)) {
        state.lastRejected = entry;
      }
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
    getRendererMethods(context) {
      return [
        {
          method: "cli/requestAccess",
          handler: (requester: ApprovalRequester, { signal }: RequestContext) =>
            context.dispatch("requestAccess", { requester, signal }),
        },
        {
          method: "cli/confirmQuery",
          handler: (request: ActionRequest, { signal }: RequestContext) =>
            context.dispatch("confirmQuery", { request, signal }),
        },
        {
          method: "cli/activityStarted",
          handler: (entry: CliActivityStarted) =>
            context.commit("activityStarted", entry),
        },
        {
          method: "cli/activityEnded",
          handler: (entry: CliActivityEnded) =>
            context.commit("activityEnded", entry),
        },
        {
          method: "cli/setClients",
          handler: (clients: CliClientSnapshot[]) =>
            context.commit("setClients", clients),
        },
      ];
    },
    async requestAccess(
      context,
      params: { requester: ApprovalRequester; signal: AbortSignal },
    ): Promise<Access> {
      const resolvers = Promise.withResolvers<Access>();
      params.signal.addEventListener(
        "abort",
        () => resolvers.reject(
          new DOMException("The request was cancelled.", "AbortError"),
        ),
        { once: true },
      );
      context.commit("setPendingApproval", {
        requester: params.requester,
        resolvers,
      });
      try {
        return await resolvers.promise;
      } finally {
        context.commit("setPendingApproval", null);
      }
    },
    async confirmQuery(
      context,
      params: { request: ActionRequest; signal: AbortSignal },
    ): Promise<ActionAnswer> {
      const resolvers = Promise.withResolvers<ActionAnswer>();
      params.signal.addEventListener(
        "abort",
        () => resolvers.resolve({ allowed: false }),
        { once: true },
      );
      const action: ReviewingAction = { request: params.request, resolvers };
      context.commit("addPendingAction", action);
      try {
        return await resolvers.promise;
      } finally {
        context.commit("removePendingAction", action);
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
