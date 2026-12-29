<template>
  <base-modal
    name="cli-action-modal"
    min-width="min(60rem, 90vw)"
    max-width="min(60rem, 90vw)"
    @closed="closed"
  >
    <template #title>Review request</template>
    <template v-if="reviewingAction">
      <p>
        <strong>{{ reviewingAction.request.clientName }}</strong>
        wants to <strong>{{ reviewingAction.request.action }}</strong>.
      </p>
      <component
        v-if="reviewingAction.request.sql"
        :is="editorComponent"
        class="sql"
        :value="editing ? editedSql : formattedSql"
        :read-only="!editing"
        :language-id="languageId"
        @bks-value-change="editedSql = $event.value"
      />
    </template>
    <template #footer="{ close }">
      <template v-if="editing">
        <button type="button" class="btn btn-flat" @click.prevent="cancelEdit">
          Cancel
        </button>
        <button
          type="button"
          class="btn btn-primary"
          :disabled="editedSql === formattedSql"
          @click.prevent="runEdited(close)"
        >
          Run query
        </button>
      </template>
      <template v-else>
        <button
          type="button"
          class="btn btn-flat"
          @click.prevent="deny(close)"
        >
          Deny
        </button>
        <button
          v-if="reviewingAction?.request.sql"
          type="button"
          class="btn btn-flat"
          @click.prevent="edit"
        >
          Edit query
        </button>
        <button
          type="button"
          class="btn btn-primary"
          @click.prevent="allow(close)"
        >
          Allow
        </button>
      </template>
    </template>
  </base-modal>
</template>

<script lang="ts">
import Vue from "vue";
import { mapActions, mapGetters, mapMutations, mapState } from "vuex";
import SqlTextEditor from "@beekeeperstudio/ui-kit/vue/sql-text-editor";
import SurrealTextEditor from "@beekeeperstudio/ui-kit/vue/surreal-text-editor";
import BaseModal from "@/components/common/modals/BaseModal.vue";
import { safeSqlFormat } from "@/common/utils";
import { dialectFor, formatOptionsFor } from "@shared/lib/dialects/models";

export default Vue.extend({
  components: { BaseModal },
  data() {
    return {
      editing: false,
      editedSql: "",
    };
  },
  computed: {
    ...mapState(["connectionType"]),
    ...mapState("cli", ["reviewingAction"]),
    ...mapGetters(["dialectData"]),
    editorComponent() {
      if (this.connectionType === "surrealdb") {
        return SurrealTextEditor;
      }
      return SqlTextEditor;
    },
    // Only for reading: Allow still runs the client's text exactly as sent.
    formattedSql(): string {
      const sql = this.reviewingAction?.request.sql ?? "";
      const dialect = dialectFor(
        this.dialectData.queryDialectOverride ?? this.connectionType,
      );
      if (!dialect) {
        return sql;
      }
      return safeSqlFormat(sql, formatOptionsFor(dialect));
    },
    languageId() {
      if (this.dialectData.textEditorMode === "text/x-redis") {
        return "redis";
      }
      return this.dialectData.textEditorMode;
    },
  },
  methods: {
    ...mapMutations("cli", ["setReviewingAction"]),
    ...mapActions("cli", [
      "allowReviewingAction",
      "runEditedReviewingAction",
      "denyReviewingAction",
    ]),
    allow(close: () => void) {
      this.allowReviewingAction();
      close();
    },
    deny(close: () => void) {
      this.denyReviewingAction();
      close();
    },
    edit() {
      this.editedSql = this.formattedSql;
      this.editing = true;
    },
    cancelEdit() {
      this.editing = false;
    },
    runEdited(close: () => void) {
      this.runEditedReviewingAction(this.editedSql);
      close();
    },
    closed() {
      // The notice is gone once reviewed, so closing the modal is the only
      // way left to answer. After Allow this resolve does nothing.
      this.denyReviewingAction();
      this.setReviewingAction(null);
      this.editing = false;
    },
  },
});
</script>

<style lang="scss" scoped>
.sql {
  height: 20rem;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  overflow: hidden;
}
</style>
