export type {
  AnalysisResult,
  AnalysisStage,
  CallSite,
  Declaration,
  EdgeDraft,
  HandedFunction,
  LanguageAdapter,
  ModuleLinks,
  Position,
  ProjectInput,
  ProjectLayout,
  SetupCall,
  ValueRef,
} from './adapter.ts';
export { type Coverage, coverage, isUncalledExport } from './derive/coverage.ts';
export { type Derived, type DeriveOptions, derive } from './derive/derive.ts';
export { type ActionInfo, type FeatureRule, groupFeatures } from './derive/features.ts';
export { type ChangedSpan, type ImpactResult, impact } from './derive/impact.ts';
export { type ActionSlice, findUtilities, type NoiseOptions } from './derive/noise.ts';
export {
  indexForSlicing,
  type Slice,
  type SliceIndex,
  type SliceOptions,
  sliceFrom,
} from './derive/slice.ts';
export { type ViewOptions, viewTrail } from './derive/views.ts';
export { assembleGraph, changeEdges, type Graph, GraphError } from './graph.ts';
export type {
  Claim,
  DetectedEntry,
  DetectInput,
  LinkInput,
  Links,
  PackageInfo,
  Plugin,
  Trigger,
} from './plugin.ts';
