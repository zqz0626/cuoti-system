<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { filterIntakeStudents, intakeGradeTabs, nameTone } from '../../lib/intake'
import type { GradeTab } from '../../lib/intake'
import type { StudentSummary } from '../../types'

const props = withDefaults(defineProps<{
  students: StudentSummary[]
  modelValue: string
  allowGeneric?: boolean
  resetToken?: number
}>(), { allowGeneric: false, resetToken: 0 })

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
  (e: 'create'): void
}>()

const gradeFilter = ref('all')
const query = ref('')

const tabs = computed<GradeTab[]>(() => intakeGradeTabs(props.students))
const filtered = computed<StudentSummary[]>(() => filterIntakeStudents(props.students, gradeFilter.value, query.value))
const selected = computed<StudentSummary | null>(() => props.students.find(student => student.name === props.modelValue) || null)

watch(() => props.resetToken, () => {
  gradeFilter.value = 'all'
  query.value = ''
})

// 外部选中（例如新建学生）后如果被当前筛选隐藏，自动回到全部，避免“当前选择”和列表不一致。
watch(() => props.modelValue, name => {
  if (!name) return
  if (!filtered.value.some(student => student.name === name)) {
    gradeFilter.value = 'all'
    query.value = ''
  }
})

function pick(name: string) {
  emit('update:modelValue', name)
}
</script>

<template>
  <div class="cuoti-intake-field cuoti-intake-student">
    <span>
      学生
      <em v-if="allowGeneric">选填，不选就是通用</em>
      <em v-else>先按年级筛选，再输入搜索</em>
    </span>
    <div class="cuoti-student-picker">
      <div class="cuoti-student-picker-top">
        <div class="cuoti-student-grade-tabs" role="group" aria-label="按年级筛选学生">
          <button
            v-for="item in tabs"
            :key="item.id"
            type="button"
            class="cuoti-student-grade-tab"
            :data-active="gradeFilter === item.id ? 'true' : 'false'"
            @click="gradeFilter = item.id"
          >{{ item.label }} <b>{{ item.count }}</b></button>
        </div>
        <div class="cuoti-student-search">
          <input v-model="query" type="search" placeholder="输入姓名 / 分组搜索" aria-label="搜索学生">
        </div>
        <button class="cuoti-btn cuoti-student-add" type="button" @click="emit('create')">+ 新学生</button>
      </div>
      <div class="cuoti-student-picker-list">
        <button
          v-if="allowGeneric"
          type="button"
          class="cuoti-student-pick-item cuoti-student-pick-generic"
          :data-active="modelValue ? 'false' : 'true'"
          @click="pick('')"
        >
          <span class="cuoti-pick-avatar">通</span>
          <span><b>通用</b><small>不指定学生</small></span>
        </button>
        <button
          v-for="item in filtered"
          :key="item.name"
          type="button"
          class="cuoti-student-pick-item"
          :data-active="item.name === modelValue ? 'true' : 'false'"
          @click="pick(item.name)"
        >
          <span class="cuoti-pick-avatar" :data-tone="nameTone(item.name)">{{ item.name.slice(0, 1) }}</span>
          <span><b>{{ item.name }}</b><small>{{ item.grade }}<template v-if="item.group"> · {{ item.group }}</template></small></span>
        </button>
        <div v-if="!filtered.length && !allowGeneric" class="cuoti-student-picker-empty">
          {{ students.length ? '没有匹配的学生，可以换个年级或点“+ 新学生”。' : '还没有学生档案，点“+ 新学生”创建第一位学生。' }}
        </div>
        <div v-else-if="!filtered.length" class="cuoti-student-picker-empty">没有匹配的学生。</div>
      </div>
      <div class="cuoti-student-picker-current">
        当前选择：<b>{{ selected?.name || (allowGeneric ? '通用（不指定学生）' : '未选择') }}</b>
        <template v-if="selected"> · {{ selected.grade }}</template>
      </div>
    </div>
  </div>
</template>
