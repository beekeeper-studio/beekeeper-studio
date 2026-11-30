<template>
  <base-modal
    :name="modalName"
    :closable="false"
    first-focusable=".btn-danger"
    @before-close="handleBeforeClose"
    @closed="handleClosed"
    ref="modal"
  >
    <template #title> CLI approval request </template>
    <div v-if="requester" class="cli-approval-request">
      <div class="cli-approval-client">
        <i class="material-icons">smart_toy</i>
        <span class="cli-approval-client-name">{{ requester.clientName }}</span>
      </div>
      <p class="cli-approval-summary">
        Requests access to <strong>{{ requester.connectionName }}</strong>.
        Choose what it may do. Access ends when the connection is closed or
        the approval is revoked.
      </p>
      <cli-access-form
        v-model="access"
        :read-only-mode="requester.readOnlyMode"
      />
    </div>
    <template #footer>
      <button type="button" class="btn btn-flat" @click.prevent="deny">
        Deny
      </button>
      <button type="button" class="btn btn-flat" @click.prevent="approve">
        Approve
      </button>
    </template>
  </base-modal>
</template>

<script lang="ts">
import Vue from "vue";
import BaseModal from "@/components/common/modals/BaseModal.vue";
import CliAccessForm from "./CliAccessForm.vue";
import { CliError } from "@beekeeperstudio/rpc";
import type { Access } from "@beekeeperstudio/rpc";
import type { ApprovalRequester } from "@beekeeperstudio/rpc";
import type { CallContext } from "@beekeeperstudio/rpc";

function defaultAccess(): Access {
  return {
    queryTypes: ["SELECT"],
    savedQueriesRead: false,
    savedQueriesWrite: false,
    openTabs: false,
  };
}

/** A request waiting for, or showing in, the dialog. */
interface ApprovalRequest {
  params: ApprovalRequester;
  resolvers: PromiseWithResolvers<Access>;
}

/**
 * Asks the user whether a CLI client may use this window's connection.
 * Requests that arrive while the dialog is open wait their turn.
 */
export default Vue.extend({
  components: { BaseModal, CliAccessForm },
  data() {
    return {
      modalName: "cli-approval-modal",
      queue: [] as ApprovalRequest[],
      current: null as ApprovalRequest | null,
      requester: null as ApprovalRequester | null,
      access: defaultAccess(),
      denied: false,
      aborted: false,
    };
  },
  computed: {
    rpcMethods() {
      return [{ "cli/requestApproval": this.requestApproval }];
    },
  },
  methods: {
    requestApproval(
      params: ApprovalRequester,
      context: CallContext,
    ): Promise<Access> {
      const request: ApprovalRequest = {
        params,
        resolvers: Promise.withResolvers<Access>(),
      };
      context.signal.addEventListener(
        "abort",
        this.cancelRequest.bind(this, request),
        { once: true },
      );
      this.queue.push(request);
      this.showNext();
      return request.resolvers.promise;
    },
    showNext() {
      if (this.current || this.queue.length === 0) {
        return;
      }
      this.current = this.queue.shift();
      this.requester = this.current.params;
      this.access = defaultAccess();
      this.denied = false;
      this.aborted = false;
      this.$modal.show(this.modalName);
    },
    cancelRequest(request: ApprovalRequest) {
      if (request === this.current) {
        this.aborted = true;
        this.$modal.hide(this.modalName);
        return;
      }
      this.queue = this.queue.filter((queued) => queued !== request);
      request.resolvers.reject(
        new DOMException("The request was cancelled.", "AbortError"),
      );
    },
    approve() {
      this.denied = false;
      this.$refs.modal.close();
    },
    deny() {
      this.denied = true;
      this.$refs.modal.close();
    },
    handleBeforeClose() {
      const resolvers = this.current.resolvers;
      if (this.denied) {
        resolvers.reject(new CliError("APPROVAL_DENIED", "Approval was denied."));
      } else if (this.aborted) {
        resolvers.reject(
          new DOMException("The request was cancelled.", "AbortError"),
        );
      } else {
        resolvers.resolve(this.access);
      }
    },
    handleClosed() {
      this.current = null;
      this.requester = null;
      this.showNext();
    },
  },
});
</script>

<style lang="scss" scoped>
.cli-approval-client {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  padding: 0.75rem 1rem;
  margin-bottom: 0.75rem;

  .material-icons {
    font-size: 1.5rem;
  }
}

.cli-approval-client-name {
  font-weight: 600;
}

.cli-approval-summary {
  margin: 0 0 0.75rem;
}
</style>
