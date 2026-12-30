<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { apiSend } from '../../api/client'
import { DEFAULT_GRADES, errorText } from '../../lib/intake'
import type { StudentCreated } from '../../lib/intake'

const props = withDefaults(defineProps<{
  open: boolean
  grades?: string[]
  initialGrade?: string
}>(), { grades: () => [], initialGrade: '' })

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'created', student: StudentCreated): void
}>()

const name = ref('')
const grade = ref('')
const className = ref('')
const group = ref('')
const saving = ref(false)
const error = ref('')
const nameInput = ref<HTMLInputElement | null>(null)

function gradeOptions(): string[] {
  return props.grades && props.grades.length ? props.grades : DEFAULT_GRADES
}

function ensureGrade() {
  const options = gradeOptions()
  if (!grade.value || !options.includes(grade.value)) {
    grade.value = options.includes(props.initialGrade) ? props.initialGrade : (options[0] || '七上')
  }
}

watch(() => props.open, async open => {
  if (!open) return
  error.value = ''
  ensureGrade()
  await nextTick()
  nameInput.value?.focus()
}, { immediate: true })

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.open && !saving.value) emit('close')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

async function submit() {
  if (saving.value) return
  const trimmedName = name.value.trim()
  if (!trimmedName) {
    error.value = '先填学生姓名'
    nameInput.value?.focus()
    return
  }
  ensureGrade()
  saving.value = true
  error.value = ''
  try {
    const student = await apiSend<StudentCreated>('POST', '/api/students', {
      name: trimmedName,
      grade: grade.value,
      className: className.value.trim(),
      group: group.value.trim(),
    })
    name.value = ''
    className.value = ''
    group.value = ''
    emit('created', student || { name: trimmedName, grade: grade.value })
  } catch (cause) {
    error.value = errorText(cause, '创建学生失败')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div v-if="open" class="cuoti-backdrop" @click.self="saving ? undefined : emit('close')">
    <form
      class="cuoti-modal cuoti-student-create-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="intake-new-student-title"
      @submit.prevent="submit"
    >
      <div class="cuoti-student-create-head">
        <div>
          <div class="cuoti-modal-kicker">NEW STUDENT</div>
          <div id="intake-new-student-title" class="cuoti-modal-title">新增学生</div>
          <div class="cuoti-modal-sub">创建后自动选中，可以直接开始录入。</div>
        </div>
        <button class="cuoti-close" type="button" aria-label="关闭" :disabled="saving" @click="emit('close')">×</button>
      </div>
      <div class="cuoti-student-create-grid">
        <label class="cuoti-student-create-field cuoti-student-create-full">
          <span>姓名 <em>必填</em></span>
          <input ref="nameInput" v-model="name" placeholder="例如 王小明" maxlength="40" autocomplete="off">
        </label>
        <label class="cuoti-student-create-field">
          <span>当前年级 <em>必填</em></span>
          <select v-model="grade">
            <option v-for="item in gradeOptions()" :key="item" :value="item">{{ item }}</option>
          </select>
        </label>
        <label class="cuoti-student-create-field">
          <span>班级 <small>选填</small></span>
          <input v-model="className" placeholder="例如 2 班" maxlength="40">
        </label>
        <label class="cuoti-student-create-field cuoti-student-create-full">
          <span>分组 <small>选填</small></span>
          <input v-model="group" placeholder="例如 A 组" maxlength="40">
        </label>
      </div>
      <p class="cuoti-student-create-note">这里只创建学生档案。学生升学后可以在学生详情里改“当前年级”，历史错题的年级不会变。</p>
      <div v-if="error" class="cuoti-student-grade-error" role="alert">{{ error }}</div>
      <div class="cuoti-student-create-actions">
        <button class="cuoti-btn" type="button" :disabled="saving" @click="emit('close')">取消</button>
        <button class="cuoti-btn cuoti-primary" type="submit" :disabled="saving">{{ saving ? '创建中…' : '创建并选中' }}</button>
      </div>
    </form>
  </div>
</template>
