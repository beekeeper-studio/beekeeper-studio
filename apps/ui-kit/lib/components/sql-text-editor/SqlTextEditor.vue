<template>
  <div class="BksUiKit BksTextEditor BksSqlTextEditor" ref="editor" />
</template>

<script lang="ts">
import mixin from "../text-editor/mixin";
import props from "./props";
import { SqlTextEditor } from "./SqlTextEditor";
import { Entity } from "../types";
import {
  ContextMenuExtension,
  InternalContextItem,
  divider,
} from "../context-menu/menu";
import { format, formatDialect } from "sql-formatter";
import ProxyEmit from "../mixins/ProxyEmit";
import Vue from "vue";
import { TextEditorMenuContext } from "../text-editor";
import { SqlTextEditorMenuContext } from "./types";

// Pass the schema-qualified name when schema is known, so consumers
// can disambiguate between e.g. "public.users" and "other.users".
function qualifiedName(entity: Entity): string {
  return "schema" in entity && entity.schema
    ? `${entity.schema}.${entity.name}`
    : entity.name;
}

export default Vue.extend({
  data() {
    return {
      internalActionsKeymap: [{
        key: "Mod-Shift-f",
        // @ts-ignore this does exist ts you moron
        run: this.formatSql
      }],
      selectedQuery: "",
    }
  },
  mixins: [mixin, ProxyEmit],

  props,

  watch: {
    defaultSchema() {
      if (!this.textEditor) return;
      this.applyCompletionSource();
    },
    entities() {
      if (!this.textEditor || this.disableSchemaCompletion) return;
      this.applyCompletionSource();
    },
    formatterConfig() {
      this.formatSql()
    }
  },

  methods: {
    constructTextEditor() {
      return new SqlTextEditor({
        identiferDialect: this.identifierDialect,
        paramTypes: this.paramTypes,
        keywordCasing: this.keywordCasing,
        quoteIdentifiers: this.quoteIdentifiers,
        quoteCharacter: this.quoteCharacter,
        disableKeywordCompletion: this.disableKeywordCompletion,
        disableSchemaCompletion: this.disableSchemaCompletion,
        activateOnTyping: this.activateOnTyping,
        onQuerySelectionChange: (params) => {
          this.selectedQuery = params.selectedQuery.text;
          this.$emit("bks-query-selection-change", params)
        },
        columnsGetter: (entity: Entity) => {
          return this.columnsGetter?.(qualifiedName(entity)) || [];
        },
        relationsGetter: this.relationsGetter
          ? (entity: Entity) => this.relationsGetter(qualifiedName(entity)) || []
          : undefined,
      });
    },
    initialized() {
      this.applyCompletionSource();
    },
    applyCompletionSource() {
      this.textEditor.setCompletionSource({
        defaultSchema: this.defaultSchema,
        entities: this.entities,
      });
    },
    addFormatItemsToContextMenu(items: InternalContextItem<unknown>[]) {
      const formatItem: InternalContextItem<unknown> = {
        label: `Format Query`,
        id: "text-format",
        handler: this.formatSql,
        shortcut: "Control+Shift+F",
      };

      if (this.allowPresets && this.presets?.length > 0) {
        const currentFormatterId = this.formatterConfig?.id;
        formatItem.items = [
          {
            label: "Format with current config",
            id: "format-default",
            handler: this.formatSql,
            shortcut: "Control+Shift+F"
          },
          divider,
          ...this.presets.map((preset) => ({
            label: `${preset.name}${preset.id === currentFormatterId ? ' *' : ''}`,
            id: `format-preset-${preset.id}`,
            handler: () => this.applyAndFormatPreset(preset),
          }))
        ];
      }

      return [
        ...items,
        divider,
        formatItem
      ];
    },
    contextMenuItemsModifier(
      _event,
      items: InternalContextItem<unknown>[],
      context: TextEditorMenuContext
    ): ReturnType<ContextMenuExtension<SqlTextEditorMenuContext>> {
      if (!this.readOnly) {
        items = this.addFormatItemsToContextMenu(items);
      }

      return {
        items,
        context: {
          ...context,
          selectedQuery: this.selectedQuery,
        },
      };
    },
    applyAndFormatPreset(preset) {
      this.$emit("bks-apply-preset", { id: preset.id, ...preset.config });
    },
    formatSql() {
      if(this.value == null || this.value.trim() === '') return

      let formatted: string;
      try {
        if (this.formatterDialectOptions) {
          formatted = formatDialect(this.value, {
            dialect: this.formatterDialectOptions,
            ...this.formatterConfig
          });
        } else {
          formatted = format(this.value, {
            language: this.formatterDialect,
            ...this.formatterConfig
          });
        }
      } catch (_e) {
        // Fall back silently — a parse error in the formatter shouldn't
        // clobber what the user typed.
        formatted = this.value;
      }
      this.$emit("bks-value-change", { value: formatted });
    },
  },

  mounted() {
    this.contextMenuExtensions.push(this.contextMenuItemsModifier);
  },
});
</script>
