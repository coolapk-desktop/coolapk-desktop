<template>
  <section class="feed-report-page custom-scrollbar">
    <header class="report-header"><button aria-label="返回" @click="goBack"><i class="fas fa-arrow-left"></i></button><h1>举报{{ isReplyReport ? '回复' : '动态' }}</h1></header>
    <div v-if="loading" class="report-state"><LoadingState text="正在加载举报表单…" /></div>
    <div v-else-if="loadError" class="report-state"><ErrorState :message="loadError" @retry="load" /></div>
    <template v-else-if="report">
      <h2 class="report-section-title">举报{{ isReplyReport ? '回复' : '动态' }}</h2>
      <div class="report-target">
        <div class="report-author"><AppAvatar :src="report.avatar" :size="28" /><span>{{ report.author }}</span></div>
        <div class="report-content" v-html="report.content" @click="handleAnchorClick(router, $event)"></div>
      </div>
      <form @submit.prevent="submit">
        <h2 class="report-section-title">举报原因</h2>
        <fieldset :disabled="submitting || submitted" class="report-reasons">
          <label v-for="item in report.reasons" :key="item" class="report-reason">
            <input v-model="reason" type="radio" name="report_reason" :value="item" />
            <input v-if="item === '其他'" v-model="customReason" name="custom_report_reason" class="report-custom-reason" placeholder="请输入自定义举报原因" maxlength="1000" @focus="reason = item" />
            <span v-else>{{ item }}</span>
          </label>
        </fieldset>
        <h2 class="report-section-title">图片</h2>
        <div class="report-pictures">
          <div v-for="(picture, index) in pictures" :key="picture.preview" class="report-picture"><img :src="picture.preview" alt="举报附件" /><button v-if="!submitting && !submitted" type="button" aria-label="移除图片" @click="removePicture(index)">×</button></div>
          <label v-if="pictures.length < 9 && !submitted" class="report-add-picture"><span>+</span><input type="file" accept="image/*" multiple :disabled="submitting" aria-label="添加举报图片" @change="addPictures" /></label>
        </div>
        <p v-if="submitError" class="report-error" role="alert">{{ submitError }}</p>
        <p v-if="submitted" class="report-success" role="status">{{ successMessage }}</p>
        <div class="report-submit-area"><AppButton class="report-submit" type="submit" :loading="submitting" :disabled="submitted || !reason || (reason === '其他' && !customReason.trim())">{{ submitted ? '已提交' : '提交' }}</AppButton></div>
      </form>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useRouter } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { parseFeedReport } from '../../utils/feedReport';
import { navigateBack } from '../../utils/navigation';
import { handleAnchorClick } from '../../utils/anchorClick';
import AppAvatar from '../common/AppAvatar.vue';
import AppButton from '../common/AppButton.vue';
import LoadingState from '../common/LoadingState.vue';
import ErrorState from '../common/ErrorState.vue';
const props = defineProps<{ url: string }>();
const router = useRouter();
const isReplyReport = computed(() => /type=(?:feed_)?reply(?:&|$)/.test(props.url));
const report = ref<ReturnType<typeof parseFeedReport> | null>(null);
const loading = ref(false), loadError = ref(''), reason = ref(''), customReason = ref('');
const submitting = ref(false), submitted = ref(false), submitError = ref(''), successMessage = ref('');
const pictures = ref<Array<{ file: File; preview: string; uploaded?: string }>>([]);
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
function goBack() { navigateBack(router); }
async function load() {
  loading.value = true; loadError.value = '';
  try {
    const response: any = await CoolapkTauriAPI.fetchExternalPage(props.url);
    if (response?.data?.status >= 400) throw new Error(`页面返回 HTTP ${response.data.status}`);
    report.value = parseFeedReport(response?.data?.html || '', props.url);
  } catch (error) { loadError.value = errorMessage(error); }
  finally { loading.value = false; }
}
function addPictures(event: Event) {
  const input = event.target as HTMLInputElement;
  for (const file of Array.from(input.files || [])) {
    if (pictures.value.length >= 9) { submitError.value = '最多添加 9 张图片'; break; }
    if (!file.type.startsWith('image/')) { submitError.value = '请选择图片文件'; continue; }
    pictures.value.push({ file, preview: URL.createObjectURL(file) });
  }
  input.value = '';
}
function removePicture(index: number) { URL.revokeObjectURL(pictures.value[index]!.preview); pictures.value.splice(index, 1); }
async function submit() {
  if (!report.value || submitting.value || submitted.value || !reason.value || (reason.value === '其他' && !customReason.value.trim())) return;
  submitting.value = true; submitError.value = '';
  try {
    for (const picture of pictures.value) {
      if (picture.uploaded) continue;
      const uploaded: any = await CoolapkTauriAPI.uploadImage(new Uint8Array(await picture.file.arrayBuffer()), picture.file.name, picture.file.type, 'feed_report');
      const url = typeof uploaded === 'string' ? uploaded : uploaded?.url || uploaded?.data?.url || (typeof uploaded?.data === 'string' ? uploaded.data : '');
      if (!url) throw new Error('举报图片上传失败，请重试');
      picture.uploaded = url;
    }
    const response: any = await CoolapkTauriAPI.submitFeedReport(report.value.id, report.value.type, reason.value, customReason.value.trim(), report.value.requestHash, pictures.value.map(item => item.uploaded!));
    const result = response?.data ?? response;
    const status = result?.status == null ? null : Number(result.status);
    if ((status !== null && ![1, 200].includes(status)) || (result?.code != null && ![0, 1, 200].includes(Number(result.code)))) throw new Error(result?.message || '举报提交失败');
    if (!result || (result.status == null && result.code == null && !result.message)) throw new Error('举报服务返回异常');
    submitted.value = true; successMessage.value = result.message || '举报已提交';
  } catch (error) { submitError.value = errorMessage(error); }
  finally { submitting.value = false; }
}
onBeforeUnmount(() => pictures.value.forEach(picture => URL.revokeObjectURL(picture.preview)));
void load();
</script>

<style scoped>
.feed-report-page{height:100%;overflow-y:auto;background:var(--surface);color:var(--text-primary);max-width:900px;margin:auto;padding-bottom:calc(24px + env(safe-area-inset-bottom))}
.report-header{display:flex;align-items:center;gap:12px;position:sticky;top:0;background:var(--surface);z-index:2;padding:calc(12px + var(--mobile-window-controls-inset, 0px)) 16px 12px;border-bottom:1px solid var(--border)}
.report-header h1{font-size:17px;font-weight:600;margin:0;line-height:1.3}.report-header button{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:50%;background:none;border:0;color:inherit;font-size:16px;padding:0;cursor:pointer;transition:background var(--duration-fast) var(--ease-default)}.report-header button:hover{background:var(--surface-hover)}
.report-section-title{margin:0;padding:16px 16px 8px;background:var(--background-secondary);color:var(--text-secondary);font-size:13px;font-weight:500;border-bottom:1px solid var(--border)}
.report-author{display:flex;align-items:center;gap:8px;padding:14px 16px;border-bottom:1px solid var(--border);font-size:15px;font-weight:600}
.report-content{padding:14px 16px 18px 48px;font-size:15px;line-height:1.6;overflow-wrap:anywhere}.report-content :deep(a){color:var(--brand-primary)}
.report-reasons{border:0;margin:0;padding:0}.report-reason{display:flex;align-items:center;gap:14px;padding:14px 16px;min-height:50px;cursor:pointer;position:relative;font-size:15px;line-height:1.5;transition:background var(--duration-fast) var(--ease-default)}.report-reason:hover{background:var(--surface-hover)}
.report-reason::after{content:'';position:absolute;bottom:0;left:50px;right:0;border-bottom:1px solid var(--border-light,var(--border))}
.report-reason input[type=radio]{appearance:none;width:20px;height:20px;border:1.5px solid var(--text-tertiary);border-radius:50%;flex-shrink:0;margin:0;display:grid;place-content:center;cursor:pointer}
.report-reason input[type=radio]:checked{border-color:var(--brand-primary)}.report-reason input[type=radio]:checked::after{content:'';width:10px;height:10px;border-radius:50%;background:var(--brand-primary)}
.report-custom-reason{background:none;border:0;outline:0;color:inherit;font:inherit;min-width:0;width:100%}
.report-pictures{display:flex;flex-wrap:wrap;gap:10px;padding:16px}.report-picture,.report-add-picture{position:relative;width:68px;height:68px;border-radius:8px;overflow:hidden}.report-picture img{width:100%;height:100%;object-fit:cover}.report-picture button{position:absolute;right:4px;top:4px;width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;background:rgba(0,0,0,0.65);color:#fff;border:0;font-size:13px;line-height:1;cursor:pointer}
.report-add-picture{border:1px dashed var(--border);display:grid;place-items:center;font-size:28px;color:var(--text-tertiary);cursor:pointer;transition:border-color var(--duration-fast) var(--ease-default),color var(--duration-fast) var(--ease-default)}.report-add-picture:hover{border-color:var(--brand-primary);color:var(--brand-primary)}.report-add-picture input{position:absolute;top:0;right:0;bottom:0;left:0;opacity:0;width:100%;height:100%;cursor:pointer}
.report-submit-area{padding:12px 16px 24px}.report-submit{width:100%;font-size:15px}.report-error,.report-success{padding:0 16px;font-size:13.5px}.report-error{color:var(--danger)}.report-success{color:var(--brand-primary)}.report-state{padding:32px 16px}
@media(min-width:721px){.feed-report-page{border-left:1px solid var(--border);border-right:1px solid var(--border)}.report-header{padding:14px 24px}.report-content{padding-left:56px}.report-submit-area{max-width:420px;margin:auto}}
</style>
