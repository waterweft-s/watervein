<script setup lang="ts">
import { computed } from 'vue'
import { useNovelStore } from '../store'
import { isMobile } from '../lib/viewport'
import { askConfirm } from '../lib/modal'
import InspectorPerson from './InspectorPerson.vue'
import InspectorBlock from './InspectorBlock.vue'
import InspectorEvent from './InspectorEvent.vue'
import InspectorLocation from './InspectorLocation.vue'
import InspectorParticipant from './InspectorParticipant.vue'
import InspectorTimePoint from './InspectorTimePoint.vue'
import InspectorLink from './InspectorLink.vue'

const store = useNovelStore()
const sel = computed(() => store.selection)
const content = computed(() => store.content)

/** 桌面端看 inspectorCollapsed；移动端由底部抽屉状态 mobileInspectorOpen 控制 */
const showBody = computed(() => (isMobile.value ? store.mobileInspectorOpen : !store.inspectorCollapsed))

interface HeaderDeleteInfo {
  short: string
  title: string
  msg: string
}

/** 移动端面板标题栏上的删除按钮信息（底部删除按钮仅桌面端显示） */
const headerDelete = computed<HeaderDeleteInfo | null>(() => {
  const s = sel.value
  const c = content.value
  if (!s || !c) return null
  switch (s.kind) {
    case 'event': {
      const ev = c.events.find((e) => e.id === s.id)
      return ev ? { short: '删除事件', title: '删除事件', msg: `确定删除事件「${ev.name}」吗？` } : null
    }
    case 'person': {
      const p = c.persons.find((x) => x.id === s.id)
      if (!p) return null
      const used = c.events.filter((e) => e.participants.some((x) => x.personId === p.id)).length
      const blocks = c.blocks.filter((b) => b.personId === p.id).length
      const copies: string[] = []
      if (used > 0) copies.push(`${used} 个事件里的副本`)
      if (blocks > 0) copies.push(`${blocks} 个画布副本`)
      const msg = copies.length
        ? `确定删除人物「${p.name}」吗？该人物还有${copies.join('、')}，会一并移除。`
        : `确定删除人物「${p.name}」吗？`
      return { short: '删除人物', title: '删除人物', msg }
    }
    case 'location': {
      const loc = c.locations.find((x) => x.id === s.id)
      return loc
        ? {
            short: '删除地点',
            title: '删除地点',
            msg: `确定删除地点「${loc.name}」吗？其中的事件会保留，但地点字段会被清空。`,
          }
        : null
    }
    case 'timePoint': {
      const tp = c.timePoints.find((x) => x.id === s.id)
      if (!tp) return null
      const used = c.events.filter((e) => e.timePointId === tp.id).length
      const msg =
        used > 0
          ? `删除时间点「${tp.name}」后，${used} 个引用它的事件会变为未定时间。`
          : `确定删除时间点「${tp.name}」吗？`
      return { short: '删除时间点', title: '删除时间点', msg }
    }
    case 'block': {
      const b = c.blocks.find((x) => x.id === s.id)
      const p = b ? c.persons.find((x) => x.id === b.personId) : null
      return {
        short: '删除副本',
        title: '删除画布副本',
        msg: `确定删除「${p?.name ?? '人物'}」在事件线上的副本吗？人物库中的本体不受影响。`,
      }
    }
    case 'link':
      return { short: '删除连线', title: '删除因果连线', msg: '' }
    case 'participant':
      return { short: '移出事件', title: '从本事件移除', msg: '' }
    default:
      return null
  }
})

async function onHeaderDelete(): Promise<void> {
  const s = sel.value
  const info = headerDelete.value
  if (!s || !info) return
  if (s.kind === 'participant') {
    store.removeParticipant(s.eventId, s.id)
    store.toast('已从本事件移除')
    return
  }
  if (s.kind === 'link') {
    store.deleteLink(s.id)
    store.toast('已删除因果连线')
    return
  }
  const ok = await askConfirm(info.title, info.msg, { confirmText: '删除' })
  if (ok) store.deleteSelected()
}

function closeInspector(): void {
  if (isMobile.value) store.mobileInspectorOpen = false
  else store.inspectorCollapsed = true
}

const panelComp = computed(() => {
  const kind = sel.value?.kind
  if (kind === 'person') return InspectorPerson
  if (kind === 'block') return InspectorBlock
  if (kind === 'event') return InspectorEvent
  if (kind === 'location') return InspectorLocation
  if (kind === 'participant') return InspectorParticipant
  if (kind === 'timePoint') return InspectorTimePoint
  if (kind === 'link') return InspectorLink
  return null
})

const panelKey = computed(() => {
  const s = sel.value
  if (!s) return 'none'
  if (s.kind === 'participant') return `participant:${s.eventId}:${s.id}`
  return `${s.kind}:${s.id}`
})

const eventIdProp = computed(() => (sel.value?.kind === 'participant' ? sel.value.eventId : ''))

const stats = computed(() => ({
  persons: content.value?.persons.length ?? 0,
  events: content.value?.events.length ?? 0,
  locations: content.value?.locations.length ?? 0,
  timePoints: content.value?.timePoints.length ?? 0,
}))

const viewTip = computed(() => {
  switch (store.view) {
    case 'timeline':
      return '滚轮缩放时间轴；左键拖空白平移；拖时间点调间距；拖事件卡片吸附改时间。'
    case 'map':
      return '滚轮缩放画布；左键拖空白平移；右键空白处新建地点；拖动指针摆放；鼠标移到指针上展开其中的事件。'
    case 'character':
      return '滚轮缩放横轴，Shift+滚轮缩放纵轴；左键拖空白平移；拖动左侧人物名可调整人物线高度。'
    default:
      return '右键空白新建事件 / 人物；滚轮缩放画布；左键拖空白平移；拖事件两侧的圆点可连出因果线；选中后 Ctrl+C 复制、Ctrl+V 粘贴。'
  }
})
</script>

<template>
  <aside
    class="inspector"
    :class="{ collapsed: !showBody, 'mobile-open': isMobile && store.mobileInspectorOpen }"
  >
    <button
      v-if="!showBody && !isMobile"
      type="button"
      class="inspector-open-btn"
      title="展开属性面板"
      @click="store.inspectorCollapsed = false"
    >
      ‹ 属性
    </button>

    <template v-if="showBody">
      <div class="inspector-head">
        <span class="inspector-title">属性</span>
        <div class="inspector-head-actions">
          <button
            v-if="isMobile && headerDelete"
            type="button"
            class="inspector-del-btn"
            :title="headerDelete.title"
            @click="onHeaderDelete"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M2.5 4.2h11M6.2 4.2V2.8h3.6v1.4M4 4.2l.6 9h6.8l.6-9M6.8 6.6v4.2M9.2 6.6v4.2"
                fill="none"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span>{{ headerDelete.short }}</span>
          </button>
          <button type="button" class="icon-btn" title="收起属性面板" @click="closeInspector">
            ›
          </button>
        </div>
      </div>

      <div class="inspector-body">
        <component
          :is="panelComp"
          v-if="panelComp && sel"
          :key="panelKey"
          :id="sel.id"
          :event-id="eventIdProp"
        />

        <template v-else>
          <div class="empty-inspector">
            <div class="empty-mark">
              <svg viewBox="0 0 48 48" width="42" height="42" aria-hidden="true">
                <circle
                  cx="24"
                  cy="24"
                  r="17"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-dasharray="3 4"
                  opacity="0.55"
                />
                <path
                  d="M24 33c0 0-7-6.4-7-11.4a7 7 0 0 1 14 0C31 26.6 24 33 24 33Z"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.6"
                  stroke-linejoin="round"
                />
              </svg>
            </div>
            <p class="empty-title">未选中元素</p>
            <p class="empty-desc">左键点击画布上的任意元素，在这里编辑它的内容。</p>
          </div>

          <div class="novel-stats">
            <div class="stat"><strong>{{ stats.persons }}</strong><span>人物</span></div>
            <div class="stat"><strong>{{ stats.events }}</strong><span>事件</span></div>
            <div class="stat"><strong>{{ stats.locations }}</strong><span>地点</span></div>
            <div class="stat"><strong>{{ stats.timePoints }}</strong><span>时间点</span></div>
          </div>

          <div class="view-tip">
            <div class="view-tip-title">当前视图提示</div>
            <p>{{ viewTip }}</p>
          </div>
        </template>
      </div>
    </template>
  </aside>
</template>
