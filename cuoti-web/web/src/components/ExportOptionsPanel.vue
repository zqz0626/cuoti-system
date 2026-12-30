<script setup lang="ts">
import { computed } from 'vue'
import {
  EXPORT_PRIVACY_GROUPS,
  exportFieldList,
  exportSummaryText,
  type ExportField,
  type ExportFieldGroup,
  type ExportPrivacyKey,
  type ExportPrivacyState,
} from '../lib/export-options'

/**
 * 导出字段 + 隐私处理面板（学生导出 / 题目导出共用）。
 * 固定字段始终勾选且不可取消；可选字段与隐私项通过事件交给父组件状态。
 */
const props = defineProps<{
  groups: ExportFieldGroup[]
  selectedOptional: string[]
  privacy: ExportPrivacyState
}>()

const emit = defineEmits<{
  (event: 'toggle-optional', key: string, checked: boolean): void
  (event: 'toggle-all'): void
  (event: 'toggle-privacy', key: ExportPrivacyKey, checked: boolean): void
}>()

const fields = computed<ExportField[]>(() => exportFieldList(props.groups))
const optionalFields = computed<ExportField[]>(() => fields.value.filter(field => !field.required))
const requiredFields = computed<ExportField[]>(() => fields.value.filter(field => field.required))
const studentFixed = computed<ExportField[]>(() => requiredFields.value.filter(field => field.key.startsWith('student.')))
const cardFixed = computed<ExportField[]>(() => requiredFields.value.filter(field => field.key.startsWith('card.')))
const otherFixed = computed<ExportField[]>(() => requiredFields.value.filter(field => !field.key.startsWith('student.') && !field.key.startsWith('card.')))
const allOptionalSelected = computed(() => optionalFields.value.length > 0 && optionalFields.value.every(field => props.selectedOptional.includes(field.key)))
const summary = computed(() => exportSummaryText(props.groups, props.selectedOptional, props.privacy))

function onOptionalChange(key: string, event: Event): void {
  emit('toggle-optional', key, (event.target as HTMLInputElement).checked)
}

function onPrivacyChange(key: ExportPrivacyKey, event: Event): void {
  emit('toggle-privacy', key, (event.target as HTMLInputElement).checked)
}
</script>

<template>
  <section class="cuoti-account-card cuoti-export-fields-card" data-testid="export-options">
    <div class="cuoti-export-section-head">
      <div>
        <h3>导出字段</h3>
        <p class="cuoti-export-fields-sub">固定字段始终包含且不可取消；可选字段按需勾选。题卡正文会按所选字段改写；若目录提供 card.content，会由后端展开为题目、学生答案、正确答案与解析。</p>
      </div>
      <button v-if="optionalFields.length" class="cuoti-export-all" type="button" @click="emit('toggle-all')">
        {{ allOptionalSelected ? '清空可选' : '全选可选' }}
      </button>
    </div>

    <div class="cuoti-export-fixed-block">
      <div class="cuoti-export-block-head"><b>固定导出</b><span>不可取消</span></div>
      <div class="cuoti-export-fixed-groups">
        <div v-if="studentFixed.length || cardFixed.length || otherFixed.length" class="cuoti-export-fixed-row">
          <span class="cuoti-export-row-label">学生</span>
          <div class="cuoti-export-fixed-fields">
            <label v-for="field in studentFixed" :key="field.key" class="cuoti-export-fixed-field" title="固定导出，不可取消">
              <input type="checkbox" checked disabled><span>{{ field.label }}</span>
            </label>
            <span v-if="!studentFixed.length" class="v2-hint">无</span>
          </div>
        </div>
        <div v-if="studentFixed.length || cardFixed.length || otherFixed.length" class="cuoti-export-fixed-row">
          <span class="cuoti-export-row-label">题库</span>
          <div class="cuoti-export-fixed-fields">
            <label v-for="field in cardFixed" :key="field.key" class="cuoti-export-fixed-field" title="固定导出，不可取消">
              <input type="checkbox" checked disabled><span>{{ field.label }}</span>
            </label>
            <span v-if="!cardFixed.length" class="v2-hint">无</span>
          </div>
        </div>
        <div v-if="otherFixed.length" class="cuoti-export-fixed-row">
          <span class="cuoti-export-row-label">其他</span>
          <div class="cuoti-export-fixed-fields">
            <label v-for="field in otherFixed" :key="field.key" class="cuoti-export-fixed-field" title="固定导出，不可取消">
              <input type="checkbox" checked disabled><span>{{ field.label }}</span>
            </label>
          </div>
        </div>
        <p v-if="!requiredFields.length" class="v2-hint">当前目录没有固定字段。</p>
      </div>
    </div>

    <div class="cuoti-export-optional-block">
      <div class="cuoti-export-block-head"><b>可选字段</b><span>不勾选不会导出</span></div>
      <div v-if="optionalFields.length" class="cuoti-export-field-options">
        <label v-for="field in optionalFields" :key="field.key" class="cuoti-export-field-option">
          <input type="checkbox" :checked="props.selectedOptional.includes(field.key)" @change="onOptionalChange(field.key, $event)">
          <span>{{ field.label }}</span>
        </label>
      </div>
      <p v-else class="v2-hint">当前没有可选字段，固定字段会全部导出。</p>
    </div>

    <div class="cuoti-export-privacy-block">
      <div class="cuoti-export-block-head">
        <b>隐私处理</b>
        <span>擦除固定字段里的敏感内容，导出结构不变；匿名学生姓名同步处理 PDF，其余作用于学生/题库 JSON 与题卡正文</span>
      </div>
      <div class="cuoti-export-privacy-groups">
        <div v-for="group in EXPORT_PRIVACY_GROUPS" :key="group.label" class="cuoti-export-privacy-group">
          <div class="cuoti-export-privacy-group-title">{{ group.label }}</div>
          <div class="cuoti-export-privacy-options">
            <label
              v-for="item in group.items"
              :key="item.key"
              class="cuoti-export-privacy-option"
              :title="item.hint || ''"
            >
              <input type="checkbox" :checked="props.privacy[item.key]" @change="onPrivacyChange(item.key, $event)">
              <span>{{ item.label }}</span>
            </label>
          </div>
        </div>
      </div>
    </div>

    <div class="cuoti-export-summary">
      <span>将导出</span>
      <p data-testid="export-summary">{{ summary }}</p>
    </div>
  </section>
</template>
