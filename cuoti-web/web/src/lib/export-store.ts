import { reactive } from 'vue'
import {
  defaultExportSwitches,
  defaultPdfFilter,
  defaultPrivacy,
  defaultProfileFilter,
  defaultStudentFilter,
  defaultWrongFilter,
  emptyImportSelection,
  type ExportCatalogData,
  type ExportHistoryItem,
  type ExportPrivacyState,
  type ExportSwitchState,
  type ImportHistoryItem,
  type ImportPreviewData,
  type ImportSelectionState,
  type PdfFilter,
  type ProfileFilter,
  type StudentFilter,
  type TransferTarget,
  type WrongFilter,
} from './export-options'

export type ExportScope = 'students' | 'wrong' | 'papers' | 'reports' | 'profiles'

export type ExportBusy = '' | 'export' | 'students' | 'wrong' | 'papers' | 'reports' | 'profiles' | 'transfer'

export interface ExportMessage {
  text: string
  error: boolean
}

export interface ExportPageState {
  catalog: ExportCatalogData | null
  catalogLoading: boolean
  catalogError: string
  fieldsInitialized: boolean
  selectedOptionalFields: string[]
  privacy: ExportPrivacyState
  switches: ExportSwitchState
  studentFilter: StudentFilter
  wrongFilter: WrongFilter
  paperFilter: PdfFilter
  reportFilter: PdfFilter
  profileFilter: ProfileFilter
  selectedStudentIds: string[]
  selectedCardIds: string[]
  selectedPaperIds: string[]
  selectedReportIds: string[]
  selectedProfileIds: string[]
  /** 要导出的内容类型（可多选）；为空时不显示任何挑选面板。 */
  exportScopes: ExportScope[]
  studentSubTab: 'students' | 'profiles'
  message: ExportMessage | null
  busy: ExportBusy
  transferTargets: TransferTarget[]
  transferTargetsLoaded: boolean
  transferTargetsLoading: boolean
  transferTargetsError: string
  transferTargetId: string
  exportHistory: ExportHistoryItem[] | null
  exportHistoryLoading: boolean
  exportHistoryError: string
  importHistory: ImportHistoryItem[] | null
  importHistoryLoading: boolean
  importHistoryError: string
  historyMode: 'import' | 'export'
  historyQuery: string
  historyPage: number
  importPreview: ImportPreviewData | null
  importSelection: ImportSelectionState
  importBusy: boolean
  importMode: 'preview' | 'direct'
}

/**
 * 页面级共享状态。App.vue 的 <RouterView :key="route.fullPath"> 会在 ?tab= 变化时重建组件，
 * 把目录、筛选、已选内容与导入预览放在模块级状态里，切换分类时不会丢失。
 */
export const exportPageState = reactive<ExportPageState>({
  catalog: null,
  catalogLoading: false,
  catalogError: '',
  fieldsInitialized: false,
  selectedOptionalFields: [],
  privacy: defaultPrivacy(),
  switches: defaultExportSwitches(),
  studentFilter: defaultStudentFilter(),
  wrongFilter: defaultWrongFilter(),
  paperFilter: defaultPdfFilter(),
  reportFilter: defaultPdfFilter(),
  profileFilter: defaultProfileFilter(),
  selectedStudentIds: [],
  selectedCardIds: [],
  selectedPaperIds: [],
  selectedReportIds: [],
  selectedProfileIds: [],
  exportScopes: [],
  studentSubTab: 'students',
  message: null,
  busy: '',
  transferTargets: [],
  transferTargetsLoaded: false,
  transferTargetsLoading: false,
  transferTargetsError: '',
  transferTargetId: '',
  exportHistory: null,
  exportHistoryLoading: false,
  exportHistoryError: '',
  importHistory: null,
  importHistoryLoading: false,
  importHistoryError: '',
  historyMode: 'import',
  historyQuery: '',
  historyPage: 1,
  importPreview: null,
  importSelection: emptyImportSelection(),
  importBusy: false,
  importMode: 'preview',
})
