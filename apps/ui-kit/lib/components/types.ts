export interface TableColumn {
  /** The key of the column in the data array. */
  field: string;
  /** The data type of the column. */
  dataType?: string;
}

export type BaseData = Array<Record<string, any>>;

export type Entity = TableEntity | RoutineEntity | SchemaEntity;

export type EntityType = '' | 'table' | 'view' | 'materialized-view' | '' | 'routine' | 'schema';

interface BaseEntity {
  id?: string;
  name: string;
  entityType: EntityType;
}

export interface TableEntity extends BaseEntity {
  entityType: 'table' | 'view' | 'materialized-view' | '';
  schema?: string;
  columns?: TableColumn[];
}

export interface RoutineEntity extends BaseEntity {
  entityType: 'routine';
  schema?: string;
  returnType: string;
  returnTypeLength?: number;
  routineParams?: RoutineParam[];
}

interface RoutineParam {
  name: string;
  type: string;
  length?: number;
}

export interface SchemaEntity extends BaseEntity {
  entityType: 'schema';
}

/**
 * A foreign key between two tables. `fromColumns[i]` references
 * `toColumns[i]`; composite keys list every column pair in order.
 */
export interface TableRelation {
  constraintName?: string;
  fromSchema?: string;
  fromTable: string;
  fromColumns: string[];
  toSchema?: string;
  toTable: string;
  toColumns: string[];
}
