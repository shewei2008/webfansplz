/**
 * overlay.ts — Inspector 浏览器端遮罩层
 * 职责：开关按钮、盒模型高亮（margin/padding/content/空白斜线）、浮动信息、跳转编辑器
 */
import type { VueInspectorClient } from '../index' // 对外 client API 类型
import type { ElementTraceInfo } from './record' // 元素源码定位信息
import inspectorOptions from 'virtual:vue-inspector-options' // 插件注入的运行时配置
import { reactive, watchEffect } from 'vue' // 用 Vue 响应式驱动 overlay 重绘
import { logDetailedNodeInfo } from './inspect-dump'
import {
  events,
  isEnabled,
  lastMatchedElement,
  pinElement,
  pinnedInfo,
  pinnedPointer,
} from './listeners'
import { createPinToolbar } from './pin-toolbar'
import {
  createOverlayDimPair,
  OVERLAY_DIM_COLOR_PIN_BOX,
  domRectToOverlayDimBox,
  hideOverlayDimPair,
  injectOverlayDimStyle,
  positionOverlayDimPair,
} from './overlay-dim'

/** 右上角开关按钮用的 Logo SVG 源码（纯字符串，运行时再 parse） */
const logoSvgContent = `<svg width="62" height="12" viewBox="0 0 62 12" fill="none" xmlns="http://www.w3.org/2000/svg">
<path d="M0.988281 5.34375C0.988281 5.26562 1.00391 5.20312 1.03516 5.15625C1.07422 5.10156 1.14062 5.04688 1.23438 4.99219C1.64062 4.80469 2.00391 4.62891 2.32422 4.46484C2.65234 4.30078 2.97266 4.14453 3.28516 3.99609C3.59766 3.83984 3.92188 3.6875 4.25781 3.53906C4.60156 3.39062 5 3.23047 5.45312 3.05859C5.46094 3.05859 5.46875 3.05859 5.47656 3.05859C5.48438 3.05078 5.49609 3.04688 5.51172 3.04688C5.59766 3.04688 5.66797 3.08594 5.72266 3.16406C5.77734 3.24219 5.80469 3.32031 5.80469 3.39844C5.80469 3.48438 5.78516 3.55469 5.74609 3.60938C5.71484 3.66406 5.65234 3.71094 5.55859 3.75L2.55859 5.07422L2.71094 5.22656C2.71094 5.23438 2.75 5.25781 2.82812 5.29688C2.91406 5.32812 3.02344 5.375 3.15625 5.4375C3.28906 5.5 3.4375 5.57031 3.60156 5.64844C3.77344 5.71875 3.94141 5.79297 4.10547 5.87109C4.27734 5.94141 4.44141 6.01172 4.59766 6.08203C4.75391 6.14453 4.88672 6.20312 4.99609 6.25781C5.07422 6.29688 5.18359 6.32812 5.32422 6.35156C5.47266 6.36719 5.61328 6.39062 5.74609 6.42188C5.88672 6.45312 6.00781 6.5 6.10938 6.5625C6.21875 6.61719 6.27344 6.70703 6.27344 6.83203C6.27344 6.94141 6.23047 7.02734 6.14453 7.08984C6.06641 7.14453 5.97656 7.17188 5.875 7.17188C5.77344 7.17188 5.625 7.15234 5.42969 7.11328C5.24219 7.06641 5.02344 7.00781 4.77344 6.9375C4.53125 6.85938 4.26562 6.76953 3.97656 6.66797C3.69531 6.56641 3.41406 6.46484 3.13281 6.36328C2.85156 6.26172 2.58203 6.15625 2.32422 6.04688C2.06641 5.9375 1.83594 5.83984 1.63281 5.75391C1.4375 5.66016 1.28125 5.57812 1.16406 5.50781C1.04688 5.4375 0.988281 5.38281 0.988281 5.34375Z" fill="#42D392"/>
<path d="M7.60066 0.599999H7.70866C7.77266 0.599999 7.82866 0.624 7.87666 0.672C7.92466 0.72 7.94866 0.776 7.94866 0.84V8.76C7.94866 8.824 7.92466 8.88 7.87666 8.928C7.82866 8.976 7.77266 9 7.70866 9H7.60066C7.52866 9 7.46866 8.976 7.42066 8.928C7.38066 8.88 7.36066 8.824 7.36066 8.76V0.84C7.36066 0.776 7.38066 0.72 7.42066 0.672C7.46866 0.624 7.52866 0.599999 7.60066 0.599999ZM11.851 2.976C12.451 2.976 12.911 3.136 13.231 3.456C13.551 3.768 13.711 4.228 13.711 4.836V8.76C13.711 8.92 13.635 9 13.483 9H13.387C13.227 9 13.147 8.92 13.147 8.76V4.968C13.147 4.016 12.711 3.54 11.839 3.54C11.383 3.54 10.995 3.72 10.675 4.08C10.587 4.152 10.511 4.188 10.447 4.188C10.303 4.188 10.227 4.108 10.219 3.948C10.219 3.884 10.235 3.82 10.267 3.756C10.435 3.524 10.659 3.336 10.939 3.192C11.219 3.048 11.523 2.976 11.851 2.976ZM9.823 3.012H9.919C9.983 3.012 10.039 3.036 10.087 3.084C10.135 3.124 10.159 3.18 10.159 3.252V8.76C10.159 8.832 10.135 8.892 10.087 8.94C10.039 8.98 9.983 9 9.919 9H9.823C9.759 9 9.703 8.98 9.655 8.94C9.607 8.892 9.583 8.832 9.583 8.76V3.252C9.583 3.18 9.607 3.124 9.655 3.084C9.703 3.036 9.759 3.012 9.823 3.012ZM15.5172 4.572C15.5172 4.116 15.6692 3.736 15.9732 3.432C16.2852 3.128 16.7452 2.976 17.3532 2.976C17.9692 2.976 18.4412 3.128 18.7692 3.432C19.0972 3.728 19.2612 4.168 19.2612 4.752C19.2612 4.816 19.2372 4.872 19.1892 4.92C19.1492 4.96 19.0972 4.98 19.0332 4.98H18.9252C18.8612 4.98 18.8052 4.96 18.7572 4.92C18.7172 4.872 18.6972 4.82 18.6972 4.764C18.6972 3.956 18.2452 3.552 17.3412 3.552C16.9252 3.552 16.6092 3.652 16.3932 3.852C16.1852 4.052 16.0812 4.304 16.0812 4.608C16.0812 4.912 16.1812 5.156 16.3812 5.34C16.5892 5.516 16.9772 5.66 17.5452 5.772C18.1132 5.884 18.5572 6.06 18.8772 6.3C19.1972 6.54 19.3572 6.9 19.3572 7.38C19.3572 7.852 19.1812 8.248 18.8292 8.568C18.4852 8.88 18.0012 9.036 17.3772 9.036C16.7612 9.036 16.2612 8.88 15.8772 8.568C15.4932 8.248 15.3012 7.78 15.3012 7.164C15.3012 6.996 15.3812 6.912 15.5412 6.912H15.6372C15.7892 6.912 15.8652 6.992 15.8652 7.152C15.8652 8.024 16.3812 8.46 17.4132 8.46C17.8772 8.46 18.2212 8.356 18.4452 8.148C18.6772 7.932 18.7932 7.668 18.7932 7.356C18.7932 7.044 18.6732 6.82 18.4332 6.684C18.1932 6.54 17.7732 6.404 17.1732 6.276C16.5812 6.148 16.1572 5.944 15.9012 5.664C15.6452 5.384 15.5172 5.02 15.5172 4.572ZM20.7741 4.956C20.7741 4.332 20.9621 3.848 21.3381 3.504C21.7221 3.152 22.2181 2.976 22.8261 2.976C23.4421 2.976 23.9421 3.148 24.3261 3.492C24.7101 3.836 24.9021 4.324 24.9021 4.956V7.044C24.9021 7.66 24.7101 8.144 24.3261 8.496C23.9421 8.848 23.4421 9.024 22.8261 9.024C22.2181 9.024 21.7221 8.86 21.3381 8.532V11.772C21.3381 11.924 21.2621 12 21.1101 12H21.0021C20.8501 12 20.7741 11.924 20.7741 11.772V4.956ZM23.9061 3.912C23.6261 3.672 23.2701 3.552 22.8381 3.552C22.4061 3.552 22.0461 3.676 21.7581 3.924C21.4781 4.164 21.3381 4.512 21.3381 4.968V7.884C21.8261 8.26 22.3061 8.448 22.7781 8.448C23.2501 8.448 23.6261 8.324 23.9061 8.076C24.1941 7.828 24.3381 7.476 24.3381 7.02V4.968C24.3381 4.504 24.1941 4.152 23.9061 3.912ZM27.0353 4.956C27.0353 4.324 27.2273 3.836 27.6113 3.492C27.9953 3.148 28.4953 2.976 29.1113 2.976C29.7273 2.976 30.2233 3.152 30.5993 3.504C30.9753 3.848 31.1633 4.332 31.1633 4.956V5.676C31.1633 6.02 30.9993 6.192 30.6713 6.192H28.0793C28.0073 6.192 27.9473 6.168 27.8993 6.12C27.8593 6.072 27.8393 6.016 27.8393 5.952V5.856C27.8393 5.792 27.8593 5.736 27.8993 5.688C27.9473 5.64 28.0073 5.616 28.0793 5.616H30.5993V4.968C30.5993 4.512 30.4593 4.164 30.1793 3.924C29.8993 3.676 29.5433 3.552 29.1113 3.552C28.6793 3.552 28.3193 3.676 28.0313 3.924C27.7513 4.164 27.6113 4.512 27.6113 4.968V7.032C27.6113 7.488 27.7513 7.84 28.0313 8.088C28.3193 8.328 28.6753 8.448 29.0993 8.448C29.5313 8.448 29.8873 8.332 30.1673 8.1C30.4553 7.86 30.5993 7.52 30.5993 7.08C30.5993 7.016 30.6193 6.96 30.6593 6.912C30.7073 6.864 30.7633 6.84 30.8273 6.84H30.9233C30.9953 6.84 31.0513 6.864 31.0913 6.912C31.1393 6.96 31.1633 7.016 31.1633 7.08C31.1553 7.696 30.9633 8.176 30.5873 8.52C30.2113 8.856 29.7193 9.024 29.1113 9.024C28.5033 9.024 28.0033 8.852 27.6113 8.508C27.2273 8.156 27.0353 7.668 27.0353 7.044V4.956ZM32.9181 4.956C32.9181 4.324 33.1101 3.836 33.4941 3.492C33.8781 3.148 34.3781 2.976 34.9941 2.976C35.6101 2.976 36.1061 3.152 36.4821 3.504C36.8581 3.848 37.0461 4.332 37.0461 4.956C37.0461 5.108 36.9661 5.184 36.8061 5.184H36.7101C36.5581 5.184 36.4821 5.108 36.4821 4.956C36.4821 4.5 36.3421 4.152 36.0621 3.912C35.7821 3.672 35.4261 3.552 34.9941 3.552C34.5621 3.552 34.2021 3.676 33.9141 3.924C33.6341 4.164 33.4941 4.512 33.4941 4.968V7.032C33.4941 7.488 33.6341 7.84 33.9141 8.088C34.2021 8.328 34.5621 8.448 34.9941 8.448C35.4261 8.448 35.7781 8.332 36.0501 8.1C36.3301 7.86 36.4741 7.52 36.4821 7.08C36.4821 7.016 36.5021 6.96 36.5421 6.912C36.5901 6.864 36.6461 6.84 36.7101 6.84H36.8061C36.8781 6.84 36.9341 6.864 36.9741 6.912C37.0221 6.96 37.0461 7.016 37.0461 7.08C37.0301 7.688 36.8341 8.164 36.4581 8.508C36.0821 8.852 35.5901 9.024 34.9821 9.024C34.3821 9.024 33.8861 8.852 33.4941 8.508C33.1101 8.156 32.9181 7.668 32.9181 7.044V4.956ZM39.4927 0.24H39.5887C39.7407 0.24 39.8167 0.316 39.8167 0.468L39.7807 7.152C39.7887 7.56 39.9007 7.876 40.1167 8.1C40.3407 8.324 40.6327 8.436 40.9927 8.436H41.2927C41.3567 8.436 41.4087 8.46 41.4487 8.508C41.4967 8.556 41.5207 8.608 41.5207 8.664V8.76C41.5207 8.92 41.3407 9 40.9807 9C40.4527 9 40.0287 8.84 39.7087 8.52C39.3887 8.192 39.2247 7.74 39.2167 7.164L39.2527 0.468C39.2687 0.316 39.3487 0.24 39.4927 0.24ZM38.5687 3H38.8567C38.9287 3 38.9847 3.024 39.0247 3.072C39.0727 3.12 39.0967 3.176 39.0967 3.24V3.312C39.0967 3.376 39.0727 3.432 39.0247 3.48C38.9847 3.528 38.9287 3.552 38.8567 3.552H38.5687C38.4967 3.552 38.4367 3.528 38.3887 3.48C38.3487 3.432 38.3287 3.376 38.3287 3.312V3.24C38.3287 3.176 38.3487 3.12 38.3887 3.072C38.4367 3.024 38.4967 3 38.5687 3ZM40.1767 3H41.0647C41.1287 3 41.1807 3.024 41.2207 3.072C41.2687 3.12 41.2927 3.176 41.2927 3.24V3.312C41.2927 3.376 41.2687 3.432 41.2207 3.48C41.1807 3.528 41.1287 3.552 41.0647 3.552H40.1767C40.1127 3.552 40.0567 3.528 40.0087 3.48C39.9607 3.432 39.9367 3.376 39.9367 3.312V3.24C39.9367 3.176 39.9607 3.12 40.0087 3.072C40.0567 3.024 40.1127 3 40.1767 3ZM43.008 4.956C43.008 4.324 43.2 3.836 43.584 3.492C43.968 3.148 44.468 2.976 45.084 2.976C45.7 2.976 46.196 3.152 46.572 3.504C46.948 3.848 47.136 4.332 47.136 4.956V7.044C47.136 7.668 46.948 8.156 46.572 8.508C46.196 8.852 45.7 9.024 45.084 9.024C44.476 9.024 43.976 8.852 43.584 8.508C43.2 8.156 43.008 7.668 43.008 7.044V4.956ZM46.572 4.956C46.572 4.5 46.432 4.152 46.152 3.912C45.872 3.664 45.516 3.54 45.084 3.54C44.652 3.54 44.292 3.664 44.004 3.912C43.716 4.152 43.572 4.5 43.572 4.956V7.044C43.572 7.5 43.716 7.852 44.004 8.1C44.292 8.34 44.652 8.46 45.084 8.46C45.516 8.46 45.872 8.34 46.152 8.1C46.432 7.852 46.572 7.5 46.572 7.044V4.956ZM51.0948 2.976C51.2468 2.976 51.3228 3.056 51.3228 3.216V3.3C51.3228 3.364 51.2988 3.42 51.2508 3.468C51.2108 3.516 51.1588 3.54 51.0948 3.54C50.6388 3.54 50.2748 3.656 50.0028 3.888C49.7308 4.12 49.5948 4.476 49.5948 4.956V8.76C49.5948 8.832 49.5708 8.892 49.5228 8.94C49.4748 8.98 49.4188 9 49.3548 9H49.2708C49.2068 9 49.1508 8.98 49.1028 8.94C49.0548 8.892 49.0308 8.832 49.0308 8.76V4.956C49.0308 4.3 49.2148 3.808 49.5828 3.48C49.9508 3.144 50.4548 2.976 51.0948 2.976Z" fill="url(#paint0_linear_2_49)" fill-opacity="0.94"/>
<path d="M51.6953 8.66016C51.6953 8.47266 51.7188 8.29688 51.7656 8.13281C51.8203 7.96875 51.8828 7.80859 51.9531 7.65234C52.0312 7.49609 52.1094 7.34375 52.1875 7.19531C52.2656 7.03906 52.3359 6.87891 52.3984 6.71484C52.3984 6.68359 52.4141 6.61328 52.4453 6.50391C52.4766 6.39453 52.5117 6.27734 52.5508 6.15234C52.5898 6.01953 52.625 5.89844 52.6562 5.78906C52.6953 5.67188 52.7227 5.60156 52.7383 5.57812C52.7695 5.49219 52.8242 5.35938 52.9023 5.17969C52.9883 5 53.082 4.79688 53.1836 4.57031C53.2852 4.34375 53.3945 4.10547 53.5117 3.85547C53.6289 3.60547 53.7383 3.36719 53.8398 3.14062C53.9492 2.91406 54.0469 2.71094 54.1328 2.53125C54.2188 2.35156 54.2852 2.22266 54.332 2.14453C54.3398 2.10547 54.3555 2.07812 54.3789 2.0625C54.4102 2.04688 54.4414 2.03516 54.4727 2.02734C54.5117 2.01953 54.5469 2.01953 54.5781 2.02734C54.6172 2.02734 54.6484 2.02734 54.6719 2.02734C54.8203 2.02734 54.9141 2.05078 54.9531 2.09766C55 2.13672 55.0234 2.23047 55.0234 2.37891C55.0234 2.39453 55.0195 2.43359 55.0117 2.49609C55.0117 2.55859 55.0117 2.59375 55.0117 2.60156C54.7305 3.03125 54.4688 3.50781 54.2266 4.03125C53.9844 4.54688 53.7578 5.07422 53.5469 5.61328C53.3359 6.15234 53.1406 6.6875 52.9609 7.21875C52.7891 7.74219 52.6328 8.22266 52.4922 8.66016C52.4453 8.80078 52.3945 8.89453 52.3398 8.94141C52.2852 8.98828 52.1836 9.01172 52.0352 9.01172C51.9023 9.01172 51.8125 8.98438 51.7656 8.92969C51.7188 8.875 51.6953 8.78516 51.6953 8.66016Z" fill="#213547"/>
<path d="M56.4883 7.61719V7.26562C56.4883 7.21875 56.4961 7.18359 56.5117 7.16016C56.5273 7.12891 56.5508 7.09766 56.582 7.06641C56.6133 7.03516 56.6641 7 56.7344 6.96094L59.6992 4.89844C59.793 4.88281 59.8711 4.84375 59.9336 4.78125C59.9961 4.71875 60.0312 4.64062 60.0391 4.54688C59.9844 4.53125 59.8984 4.50781 59.7812 4.47656C59.6719 4.44531 59.5469 4.41016 59.4062 4.37109C59.2656 4.32422 59.1133 4.27734 58.9492 4.23047C58.793 4.17578 58.6406 4.12891 58.4922 4.08984L58.1172 3.96094C58 3.92188 57.918 3.89062 57.8711 3.86719C57.8398 3.85938 57.7812 3.83594 57.6953 3.79688C57.6172 3.75 57.5156 3.70312 57.3906 3.65625C57.2734 3.60156 57.1445 3.54297 57.0039 3.48047C56.8711 3.41016 56.7344 3.34375 56.5938 3.28125C56.4609 3.21094 56.332 3.14844 56.207 3.09375C56.0898 3.03906 56 2.99219 55.9375 2.95312C55.875 2.92188 55.8086 2.88672 55.7383 2.84766C55.668 2.80859 55.6055 2.76172 55.5508 2.70703C55.4961 2.65234 55.4453 2.59375 55.3984 2.53125C55.3594 2.46875 55.3398 2.40234 55.3398 2.33203C55.3398 2.28516 55.3438 2.23828 55.3516 2.19141C55.3672 2.14453 55.3867 2.10156 55.4102 2.0625C55.4414 2.01562 55.4727 1.98047 55.5039 1.95703C55.5352 1.92578 55.582 1.91016 55.6445 1.91016C55.6445 1.91016 55.6484 1.91406 55.6562 1.92188C55.6641 1.92188 55.6719 1.92188 55.6797 1.92188C55.6875 1.92969 55.6953 1.93359 55.7031 1.93359C55.7188 1.93359 55.7383 1.94531 55.7617 1.96875C55.7852 1.98438 55.8086 2.00391 55.832 2.02734C55.8555 2.05078 55.875 2.07422 55.8906 2.09766C55.9141 2.12109 55.9297 2.14062 55.9375 2.15625C56.3594 2.39844 56.7734 2.60156 57.1797 2.76562C57.5938 2.92969 58.0078 3.07812 58.4219 3.21094C58.8359 3.33594 59.25 3.46094 59.6641 3.58594C60.0781 3.70312 60.5078 3.83594 60.9531 3.98438C61.0859 4.03125 61.1953 4.10547 61.2812 4.20703C61.375 4.30078 61.4219 4.42188 61.4219 4.57031C61.4219 4.625 61.4102 4.67578 61.3867 4.72266C61.3633 4.76953 61.2969 4.78906 61.1875 4.78125L56.8398 7.85156C56.832 7.85938 56.8203 7.86328 56.8047 7.86328H56.7461C56.6758 7.86328 56.6211 7.85156 56.582 7.82812C56.5508 7.80469 56.5273 7.77734 56.5117 7.74609C56.4961 7.70703 56.4883 7.66406 56.4883 7.61719Z" fill="#42B883"/>
<defs>
<linearGradient id="paint0_linear_2_49" x1="31.5" y1="-3" x2="31.5" y2="15" gradientUnits="userSpaceOnUse">
<stop offset="0.515625" stop-color="#42D392"/>
<stop offset="0.552083" stop-color="#42B883"/>
</linearGradient>
</defs>
</svg>`

export * from './listeners' // 再导出 listeners，便于外部只引 overlay

/** 带此属性的节点会被命中检测忽略（overlay 自身也要挂上，避免点到自己） */
const KEY_IGNORE = 'data-v-inspector-ignore'
/** DevTools 等可挂载的自定义「打开编辑器」回调 */
const OPEN_HANDLER_KEY = '__VUE_INSPECTOR_OPEN_IN_EDITOR__'
/** HMR/重复挂载时用于销毁上一份 overlay 的全局句柄（与 classic 隔离） */
const DISPOSE_KEY = '__VUE_INSPECTOR_OVERLAY_BOX_DISPOSE__'
/** overlay 根容器 DOM id */
const CONTAINER_ID = 'vue-inspector-overlay-box'
/** 注入样式的 <style> id，避免重复插入 */
const STYLE_ID = 'vue-inspector-overlay-box-style'
/** 高亮层过渡动画时长 */
const ANIMATE_DURATION = '0.1s'
/** 本遮罩对应的模式名 */
export const OVERLAY_MODE = 'box' as const

declare global {
  interface Window {
    __VUE_INSPECTOR__?: VueInspectorClient // 暴露给页面脚本的控制对象
    [OPEN_HANDLER_KEY]?: (file: string) => unknown // 可选：外部接管 open-in-editor
    [DISPOSE_KEY]?: () => void // 可选：销毁当前 overlay
  }
}

/** 当前 hover 目标的源码坐标（给 tip / openInEditor 用） */
interface LinkParams {
  file: string // 相对文件路径
  line: number // 行号
  column: number // 列号
  title: string // tip 展示用标题（现为 file）
}

/** CSS 四边尺寸（margin / padding / border） */
interface BoxSides {
  top: number
  right: number
  bottom: number
  left: number
}

/** 某元素的盒模型几何 + 空白区信息 */
interface BoxModel {
  tag: string // 标签名，如 div
  margin: BoxSides // 四边 margin 像素
  padding: BoxSides // 四边 padding 像素
  border: BoxSides // 四边 border 宽度
  marginBox: DOMRect // 含 margin 的最外框
  borderBox: DOMRect // getBoundingClientRect（border box）
  paddingBox: DOMRect // 去掉 border 后的框
  contentBox: DOMRect // 再去掉 padding 后的内容框
  /** content 内被子元素占用的矩形（挖洞用） */
  occupiedRects: DOMRect[]
  /** 是否画空白斜线：有子元素或空节点为 true；纯文本叶子为 false */
  showEmptyHatch: boolean
}

/** overlay 响应式总状态（watchEffect 依赖它重绘） */
export const state = reactive<{
  isVisible: boolean // 高亮/tip 是否显示
  isAnimated: boolean // 是否开过渡动画
  main?: ElementTraceInfo // 当前主命中元素
  boxModel?: BoxModel // 当前 hover 盒模型数据
  /** 固定层完整盒模型（与 hover 同结构，色相略不同 + 外框） */
  pinBox?: BoxModel
  sub: {
    rects?: { id: string; rect: DOMRect }[] // 同坐标其它元素的辅助高亮
  }
}>({
  isVisible: false,
  isAnimated: !inspectorOptions.reduceMotion, // 尊重系统/配置的减少动效
  sub: {},
})

/** 主元素 border-box 位置（兼容 VueInspectorClient.position） */
const position = reactive({
  x: 0,
  y: 0,
  width: 0,
  height: 0,
})

/** 当前链接参数的响应式副本 */
const linkParams = reactive<LinkParams>({
  file: '',
  line: 0,
  column: 0,
  title: '',
})

/** 注入/更新 overlay 全局 CSS（HMR 时覆盖 textContent，避免旧样式残留） */
function injectStyle(): void {
  injectOverlayDimStyle()
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = STYLE_ID
    document.head.appendChild(style)
  }
  // 以下为 overlay 专用样式：容器、开关、banner、SVG 层、浮动 tip
  style.textContent = `
#${CONTAINER_ID} {
  position: fixed; /* 铺满视口 */
  inset: 0;
  z-index: 2147483647; /* 置顶 */
  pointer-events: none; /* 默认不挡页面点击，开关单独开 pointer-events */
  font-family: Arial, Helvetica, sans-serif;
}
.vue-inspector-toggle {
  position: fixed;
  z-index: 2147483647;
  width: 100px;
  height: 19px;
  margin: 0;
  padding: 0;
  cursor: pointer;
  pointer-events: auto;
  text-align: center;
}
.vue-inspector-toggle svg {
  display: block;
  width: 100px;
  height: 19px;
}
.vue-inspector-banner {
  position: absolute;
  display: none;
  width: 260px;
  margin: 0;
  padding: 5px 8px;
  border-radius: 4px;
  color: #e9e9e9;
  background-color: #42b883;
  box-shadow: 0 1px 3px 0 rgba(0, 0, 0, 0.1), 0 1px 2px -1px rgba(0, 0, 0, 0.1);
  text-align: left;
  text-decoration: none;
  font-size: 14px;
}
.vue-inspector-banner .tip,
.vue-inspector-floats .tip {
  opacity: 0.7;
  font-size: 11px;
}
.vue-inspector-toggle:hover .vue-inspector-banner {
  display: block;
}
.vue-inspector-toggle.is-disabled:hover .vue-inspector-banner {
  display: none;
}
.vue-inspector-svg {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.vue-inspector-floats {
  position: fixed;
  z-index: 2147483647;
  max-width: min(70vw, 720px);
  padding: 6px 10px;
  border-radius: 4px;
  text-align: left;
  color: #e9e9e9;
  background-color: #42b883;
  box-shadow: 0 1px 3px 0 rgba(0, 0, 0, 0.1), 0 1px 2px -1px rgba(0, 0, 0, 0.1);
  transform: translateX(-50%);
  pointer-events: none;
  font-size: 13px;
  line-height: 1.4;
}
.vue-inspector-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.vue-inspector-meta {
  margin-top: 2px;
  font-size: 11px;
  opacity: 0.9;
  white-space: pre-line;
}
.vue-inspector-animated {
  transition: all ${ANIMATE_DURATION} ease-in;
}
@media (prefers-reduced-motion) {
  .vue-inspector-animated {
    transition: none !important;
  }
}`
}

/** 批量写入内联 style */
function applyStyles(el: HTMLElement | SVGElement, styles: Record<string, string>): void {
  Object.assign(el.style, styles)
}

/** 创建 DOM 元素的小工具 */
function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  textContent?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  if (className) el.className = className
  if (textContent) el.textContent = textContent
  return el
}

/** 把 logoSvgContent 字符串解析成 SVG 节点 */
function createLogoSvg(): SVGSVGElement {
  const template = document.createElement('template')
  template.innerHTML = logoSvgContent.trim()
  const svg = template.content.firstElementChild as SVGSVGElement
  svg.setAttribute('width', '100')
  svg.setAttribute('height', '19')
  svg.setAttribute('aria-hidden', 'true') // 装饰性图标，读屏忽略
  svg.setAttribute('focusable', 'false')
  return svg
}

/** 按启用/禁用状态改 Logo 三色（path + gradient stop） */
function setLogoColors(svg: SVGSVGElement, colors: string[]): void {
  const paths = svg.querySelectorAll('path')
  const stops = svg.querySelectorAll('stop')

  paths[0]?.setAttribute('fill', colors[0]!) // V 形
  paths[2]?.setAttribute('fill', colors[1]!) // 中间笔画
  paths[3]?.setAttribute('fill', colors[2]!) // 右侧笔画
  stops[0]?.setAttribute('stop-color', colors[0]!)
  stops[1]?.setAttribute('stop-color', colors[2]!)
}

/** 创建默认隐藏的 SVG 矩形（辅助同坐标元素高亮用） */
function createRect(fill: string, stroke = 'none'): SVGRectElement {
  const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  rect.setAttribute('fill', fill)
  rect.setAttribute('stroke', stroke)
  rect.setAttribute('rx', '0') // 直角
  rect.setAttribute('ry', '0')
  rect.style.opacity = '0' // 初始不可见，由 watchEffect 控制
  return rect
}

/** 解析 CSS 长度，非法则 0 */
function parsePx(value: string): number {
  const n = Number.parseFloat(value)
  return Number.isFinite(n) ? n : 0
}

/** 读取 margin-* / padding-* 四边 */
function readSides(style: CSSStyleDeclaration, prefix: 'margin' | 'padding'): BoxSides {
  return {
    top: parsePx(style.getPropertyValue(`${prefix}-top`)),
    right: parsePx(style.getPropertyValue(`${prefix}-right`)),
    bottom: parsePx(style.getPropertyValue(`${prefix}-bottom`)),
    left: parsePx(style.getPropertyValue(`${prefix}-left`)),
  }
}

/** 读取 border-*-width 四边 */
function readBorderSides(style: CSSStyleDeclaration): BoxSides {
  return {
    top: parsePx(style.borderTopWidth),
    right: parsePx(style.borderRightWidth),
    bottom: parsePx(style.borderBottomWidth),
    left: parsePx(style.borderLeftWidth),
  }
}

/** 四边格式化为类似 DevTools 的简写：10px / 10px 0 / 1 2 3 4 */
function formatSides(sides: BoxSides): string {
  const { top, right, bottom, left } = sides
  if (top === right && right === bottom && bottom === left) return `${top}px` // 四边相同
  if (top === bottom && left === right) return `${top}px ${left}px` // 上下 | 左右
  return `${top}px ${right}px ${bottom}px ${left}px` // 完整四值
}

/** 两矩形相交，无交集返回 null */
function intersectRect(a: DOMRect, b: DOMRect): DOMRect | null {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const right = Math.min(a.right, b.right)
  const bottom = Math.min(a.bottom, b.bottom)
  if (right <= x || bottom <= y) return null // 不相交
  return new DOMRect(x, y, right - x, bottom - y)
}

/** DOMRect → SVG path 封闭矩形（供 evenodd 挖洞） */
function rectToPath(r: DOMRect): string {
  return `M${r.x} ${r.y}h${r.width}v${r.height}h${-r.width}z`
}

/**
 * 收集 content 内「有东西」的子元素矩形（与 contentBox 求交）
 * 用于空白斜线 / 淡蓝 content 挖洞
 */
function getOccupiedRects(el: Element, contentBox: DOMRect): DOMRect[] {
  const rects: DOMRect[] = []
  for (const child of el.children) {
    if (child.id === CONTAINER_ID || child.hasAttribute?.(KEY_IGNORE)) continue // 跳过 overlay
    const childStyle = getComputedStyle(child)
    if (childStyle.display === 'none' || childStyle.visibility === 'hidden') continue // 不可见
    const r = child.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) continue // 零尺寸
    const clipped = intersectRect(r, contentBox) // 裁到 content 内
    if (clipped) rects.push(clipped)
  }
  return rects
}

/** 根据元素计算完整盒模型 */
function getBoxModel(el: Element): BoxModel {
  const borderBox = el.getBoundingClientRect() // 视口坐标下的 border box
  const style = getComputedStyle(el)
  const margin = readSides(style, 'margin')
  const padding = readSides(style, 'padding')
  const border = readBorderSides(style)

  // 向外扩 margin → marginBox
  const marginBox = new DOMRect(
    borderBox.x - margin.left,
    borderBox.y - margin.top,
    borderBox.width + margin.left + margin.right,
    borderBox.height + margin.top + margin.bottom,
  )
  // 向内缩 border → paddingBox
  const paddingBox = new DOMRect(
    borderBox.x + border.left,
    borderBox.y + border.top,
    Math.max(0, borderBox.width - border.left - border.right),
    Math.max(0, borderBox.height - border.top - border.bottom),
  )
  // 再缩 padding → contentBox
  const contentBox = new DOMRect(
    paddingBox.x + padding.left,
    paddingBox.y + padding.top,
    Math.max(0, paddingBox.width - padding.left - padding.right),
    Math.max(0, paddingBox.height - padding.top - padding.bottom),
  )

  const occupiedRects = getOccupiedRects(el, contentBox) // 子元素占用区
  const hasElementChildren = el.children.length > 0
  const hasText = Array.from(el.childNodes).some(
    (node) => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()),
  )
  // 有子元素：空白=挖洞；无子且无文本：整块空白斜线；纯文本叶子：不画斜线
  const showEmptyHatch = hasElementChildren || !hasText

  return {
    tag: el.tagName.toLowerCase(),
    margin,
    padding,
    border,
    marginBox,
    borderBox,
    paddingBox,
    contentBox,
    occupiedRects,
    showEmptyHatch,
  }
}

/** 清空 tip 用的源码坐标 */
function resetLinkParams(): void {
  linkParams.file = ''
  linkParams.line = 0
  linkParams.column = 0
  linkParams.title = ''
}

/** 隐藏 hover 高亮（不影响固定层） */
function closeOverlay(): void {
  state.isVisible = false
  state.main = undefined
  state.boxModel = undefined
  state.sub.rects = undefined
  resetLinkParams()
}

/** 同步固定层完整盒模型（独立于 hover） */
function syncPinLayer(): void {
  const info = pinnedInfo.value
  if (!info?.el) {
    state.pinBox = undefined
    return
  }
  state.pinBox = getBoxModel(info.el)
}

/** 把盒模型画到 path 层（hover / pin 共用） */
function paintBoxModel(
  box: BoxModel | undefined,
  layers: {
    margin: SVGPathElement
    padding: SVGPathElement
    content: SVGPathElement
    empty: SVGPathElement
  },
  border?: SVGRectElement,
): void {
  if (!box) {
    layers.margin.style.opacity = '0'
    layers.padding.style.opacity = '0'
    layers.content.style.opacity = '0'
    layers.empty.style.opacity = '0'
    if (border) border.style.opacity = '0'
    return
  }

  layers.margin.setAttribute('d', `${rectToPath(box.marginBox)}${rectToPath(box.borderBox)}`)
  layers.margin.style.opacity = '1'

  layers.padding.setAttribute('d', `${rectToPath(box.borderBox)}${rectToPath(box.contentBox)}`)
  layers.padding.style.opacity = '1'

  let contentD = rectToPath(box.contentBox)
  for (const hole of box.occupiedRects) contentD += rectToPath(hole)
  layers.content.setAttribute('d', contentD)
  layers.content.style.opacity = '1'

  if (box.showEmptyHatch) {
    layers.empty.setAttribute('d', contentD)
    layers.empty.style.opacity = '1'
  } else {
    layers.empty.setAttribute('d', '')
    layers.empty.style.opacity = '0'
  }

  if (border) {
    setRect(border, box.marginBox)
    border.style.opacity = '1'
  }
}

/** hover：更新 position / linkParams / boxModel / 同坐标辅助框 */
function update(result: ElementTraceInfo | undefined): void {
  if (!result?.rect || !result.el) {
    closeOverlay()
    return
  }

  const rect = result.el.getBoundingClientRect()
  position.x = rect.x
  position.y = rect.y
  position.width = rect.width
  position.height = rect.height

  const [file, line, column] = result.pos
  linkParams.file = file
  linkParams.line = line
  linkParams.column = column
  linkParams.title = file

  state.isVisible = true
  state.main = result
  state.boxModel = getBoxModel(result.el)

  const samePos = result.getElementsSamePosition()
  state.sub.rects = samePos?.map((el) => ({
    id: getElementId(el),
    rect: el.getBoundingClientRect(),
  }))

  client.onUpdated()
}

/** 滚动/缩放时同时刷新 hover 与固定层 */
function refreshOverlay(): void {
  if (state.isVisible) update(lastMatchedElement.value)
  syncPinLayer()
}

function enable(): void {
  isEnabled.value = true
}

function disable(): void {
  isEnabled.value = false
  closeOverlay()
}

function toggleEnabled(): void {
  if (isEnabled.value) disable()
  else enable()
}

/** 打开本地编辑器（已禁用） */
function openInEditor(
  _baseUrl: URL | string,
  _file?: string,
  _line?: number,
  _column?: number,
): Promise<unknown> {
  // 此处原为打开编辑器（已禁用）
  // const target =
  //   baseUrl instanceof URL ? baseUrl.searchParams.get('file') : `${file}:${line}:${column}`
  // const targetFile = target ?? ''
  // const devtoolsOpenInEditor = window[OPEN_HANDLER_KEY]
  // const promise =
  //   devtoolsOpenInEditor && targetFile
  //     ? Promise.resolve(devtoolsOpenInEditor(targetFile))
  //     : fetch(
  //         baseUrl instanceof URL
  //           ? baseUrl
  //           : `${baseUrl}/__open-in-editor?file=${encodeURIComponent(targetFile)}`,
  //         { mode: 'no-cors' },
  //       )
  // if (inspectorOptions.disableInspectorOnEditorOpen) void promise.then(disable)
  // return promise
  return Promise.resolve()
}

/** 点击：显示独立固定层 + 控制台输出详情；hover 仍可自由切换 */
function handleClick(info: ElementTraceInfo, event: MouseEvent | PointerEvent): void {
  const anchor = info.el ? getBoxModel(info.el).marginBox : undefined
  const pointer = anchor
    ? { dx: event.clientX - anchor.left, dy: event.clientY - anchor.top }
    : undefined
  pinElement(info, pointer)
  syncPinLayer()
  if (info.el) logDetailedNodeInfo(info.el, '[Vue Inspector · box]')

  console.log('此处原为打开编辑器')
  // 此处原为打开编辑器
  // const url = new URL(
  //   `${inspectorOptions.base}__open-in-editor?file=${encodeURIComponent(info.fullpath)}`,
  //   import.meta.url,
  // )
  // void openInEditor(url)
}

/** 挂到 window.__VUE_INSPECTOR__ 的控制面 */
const client: VueInspectorClient = {
  get enabled() {
    return isEnabled.value
  },
  set enabled(value: boolean) {
    isEnabled.value = value
  },
  position,
  linkParams,
  enable,
  disable,
  toggleEnabled,
  openInEditor: openInEditor as VueInspectorClient['openInEditor'],
  onUpdated() {}, // 可被外部覆写
  onEnabled() {},
  onDisabled() {},
}

/** 元素 → 稳定字符串 id（WeakMap，不泄漏 DOM） */
const elementId = new WeakMap<Element, string>()
function getElementId(el: Element): string {
  let id = elementId.get(el)
  if (!id) {
    id = Math.random().toString(16).slice(2)
    elementId.set(el, id)
  }
  return id
}

/** 把 DOMRect 写到 SVG rect 的 x/y/width/height */
function setRect(rect: SVGRectElement, domRect: DOMRect): void {
  rect.setAttribute('x', String(domRect.left))
  rect.setAttribute('y', String(domRect.top))
  rect.setAttribute('width', String(domRect.width))
  rect.setAttribute('height', String(domRect.height))
}

/**
 * 挂载盒模型高亮层（不含入口按钮，由 entry.ts 统一提供双箭头）
 * @returns dispose
 */
export function mountOverlay(): () => void {
  window[DISPOSE_KEY]?.()
  injectStyle()

  const container = createElement('div')
  container.id = CONTAINER_ID
  container.setAttribute(KEY_IGNORE, 'true')

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.classList.add('vue-inspector-svg')
  svg.setAttribute('width', '100%')
  svg.setAttribute('height', '100%')

  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs')

  // hover 空白斜线
  const hatch = document.createElementNS('http://www.w3.org/2000/svg', 'pattern')
  hatch.id = 'vue-inspector-empty-hatch-box'
  hatch.setAttribute('width', '6')
  hatch.setAttribute('height', '6')
  hatch.setAttribute('patternUnits', 'userSpaceOnUse')
  hatch.setAttribute('patternTransform', 'rotate(45)')
  const hatchBg = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  hatchBg.setAttribute('width', '6')
  hatchBg.setAttribute('height', '6')
  hatchBg.setAttribute('fill', '#a0c5e844')
  const hatchLine = document.createElementNS('http://www.w3.org/2000/svg', 'line')
  hatchLine.setAttribute('x1', '0')
  hatchLine.setAttribute('y1', '0')
  hatchLine.setAttribute('x2', '0')
  hatchLine.setAttribute('y2', '6')
  hatchLine.setAttribute('stroke', '#6fa8dc')
  hatchLine.setAttribute('stroke-width', '2')
  hatch.append(hatchBg, hatchLine)
  defs.appendChild(hatch)

  // pin 空白斜线（色相略偏暖，与 hover 区分）
  const pinHatch = document.createElementNS('http://www.w3.org/2000/svg', 'pattern')
  pinHatch.id = 'vue-inspector-empty-hatch-box-pin'
  pinHatch.setAttribute('width', '6')
  pinHatch.setAttribute('height', '6')
  pinHatch.setAttribute('patternUnits', 'userSpaceOnUse')
  pinHatch.setAttribute('patternTransform', 'rotate(45)')
  const pinHatchBg = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  pinHatchBg.setAttribute('width', '6')
  pinHatchBg.setAttribute('height', '6')
  pinHatchBg.setAttribute('fill', '#b8c8d844')
  const pinHatchLine = document.createElementNS('http://www.w3.org/2000/svg', 'line')
  pinHatchLine.setAttribute('x1', '0')
  pinHatchLine.setAttribute('y1', '0')
  pinHatchLine.setAttribute('x2', '0')
  pinHatchLine.setAttribute('y2', '6')
  pinHatchLine.setAttribute('stroke', '#5a9bc8')
  pinHatchLine.setAttribute('stroke-width', '2')
  pinHatch.append(pinHatchBg, pinHatchLine)
  defs.appendChild(pinHatch)

  svg.appendChild(defs)

  // —— 固定层（完整盒模型，略偏暖色 + 外框）画在 hover 下方 ——
  const pinMarginPath = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  pinMarginPath.setAttribute('fill', '#e6913838')
  pinMarginPath.setAttribute('fill-rule', 'evenodd')
  pinMarginPath.style.opacity = '0'
  const pinPaddingPath = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  pinPaddingPath.setAttribute('fill', '#81b38838')
  pinPaddingPath.setAttribute('fill-rule', 'evenodd')
  pinPaddingPath.style.opacity = '0'
  const pinContentPath = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  pinContentPath.setAttribute('fill', '#8fb8d828')
  pinContentPath.setAttribute('fill-rule', 'evenodd')
  pinContentPath.style.opacity = '0'
  const pinEmptyPath = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  pinEmptyPath.setAttribute('fill', 'url(#vue-inspector-empty-hatch-box-pin)')
  pinEmptyPath.setAttribute('fill-rule', 'evenodd')
  pinEmptyPath.style.opacity = '0'
  const pinBorder = createRect('none', '#c97a2e')
  pinBorder.setAttribute('stroke-width', '1')
  pinBorder.setAttribute('fill', 'none')
  svg.append(pinMarginPath, pinPaddingPath, pinContentPath, pinEmptyPath, pinBorder)

  // —— hover 层 ——
  const marginPath = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  marginPath.setAttribute('fill', '#f6b26baa')
  marginPath.setAttribute('fill-rule', 'evenodd')
  marginPath.style.opacity = '0'
  const paddingPath = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  paddingPath.setAttribute('fill', '#93c49baa')
  paddingPath.setAttribute('fill-rule', 'evenodd')
  paddingPath.style.opacity = '0'
  const contentPath = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  contentPath.setAttribute('fill', '#a0c5e866')
  contentPath.setAttribute('fill-rule', 'evenodd')
  contentPath.style.opacity = '0'
  const emptyPath = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  emptyPath.setAttribute('fill', 'url(#vue-inspector-empty-hatch-box)')
  emptyPath.setAttribute('fill-rule', 'evenodd')
  emptyPath.style.opacity = '0'
  svg.append(marginPath, paddingPath, contentPath, emptyPath)

  container.appendChild(svg)

  const mainDim = createOverlayDimPair('hover')
  const pinDim = createOverlayDimPair('pin', OVERLAY_DIM_COLOR_PIN_BOX)
  hideOverlayDimPair(mainDim)
  hideOverlayDimPair(pinDim)
  container.append(mainDim.width, mainDim.height, pinDim.width, pinDim.height)

  const floats = createElement('div', 'vue-inspector-floats')
  const title = createElement('div', 'vue-inspector-title')
  const meta = createElement('div', 'vue-inspector-meta')
  const tip = createElement('div', 'tip', 'Click to pin · Esc to unpin')
  floats.append(title, meta, tip)
  container.appendChild(floats)

  const pinToolbar = createPinToolbar(container)

  document.body.appendChild(container)

  const cleanupHover = events.on('hover', update)
  const cleanupClick = events.on('click', handleClick)
  const cleanupUnpin = events.on('unpin', () => syncPinLayer())
  const cleanupPin = events.on('pin', () => syncPinLayer())

  const cleanupEnabled = events.on('enabled', () => client.onEnabled())
  const cleanupDisabled = events.on('disabled', () => {
    closeOverlay()
    syncPinLayer()
    client.onDisabled()
  })

  document.addEventListener('scroll', refreshOverlay, true)
  window.addEventListener('resize', refreshOverlay)

  const hoverLayers = { margin: marginPath, padding: paddingPath, content: contentPath, empty: emptyPath }
  const pinLayers = {
    margin: pinMarginPath,
    padding: pinPaddingPath,
    content: pinContentPath,
    empty: pinEmptyPath,
  }
  const stopPinEffect = watchEffect(() => {
    const transition = state.isAnimated ? `all ${ANIMATE_DURATION} ease-in` : 'none'
    for (const layer of Object.values(pinLayers)) layer.style.transition = transition
    pinBorder.style.transition = transition
    if (!state.pinBox) {
      hideOverlayDimPair(pinDim)
    } else {
      positionOverlayDimPair(
        pinDim,
        domRectToOverlayDimBox(state.pinBox.borderBox),
        pinnedInfo.value?.el,
      )
    }
    paintBoxModel(state.pinBox, pinLayers, pinBorder)
    pinToolbar.update(state.pinBox?.marginBox ?? null, pinnedPointer.value)
  })

  const stopMainEffect = watchEffect(() => {
    const visible = state.isVisible && state.main?.rect && state.boxModel
    const pinned = Boolean(pinnedInfo.value)
    const transition = state.isAnimated ? `all ${ANIMATE_DURATION} ease-in` : 'none'
    for (const layer of Object.values(hoverLayers)) layer.style.transition = transition
    floats.style.transition = transition

    if (!visible || !state.boxModel) {
      paintBoxModel(undefined, hoverLayers)
      floats.style.opacity = '0'
      hideOverlayDimPair(mainDim)
      return
    }

    const box = state.boxModel
    positionOverlayDimPair(
      mainDim,
      domRectToOverlayDimBox(box.borderBox),
      state.main?.el,
    )
    paintBoxModel(box, hoverLayers)
    floats.style.opacity = pinned ? '0' : '1'

    const width = Math.round(box.borderBox.width)
    const height = Math.round(box.borderBox.height)
    title.textContent = `${box.tag}  ${width} × ${height}`
    meta.textContent = [
      `Margin: ${formatSides(box.margin)}`,
      `Padding: ${formatSides(box.padding)}`,
      `${linkParams.title}:${linkParams.line}:${linkParams.column}`,
    ].join('\n')

    if (pinned) return

    const edge = 10
    const floatsWidth = floats.clientWidth
    const floatsHeight = floats.clientHeight
    const anchor = box.marginBox
    let left = anchor.x + anchor.width / 2
    let top = anchor.y + anchor.height + 5

    left = Math.max(edge, left)
    left = Math.min(left, window.innerWidth - floatsWidth - edge)
    if (left < floatsWidth / 2) left = floatsWidth / 2 + edge

    top = Math.max(edge, top)
    top = Math.min(top, window.innerHeight - floatsHeight - edge)

    floats.style.left = `${left}px`
    floats.style.top = `${top}px`
  })

  const subMap = new Map<string, SVGRectElement>()
  const stopSubEffect = watchEffect(() => {
    const toRemove = new Set(subMap.keys())
    for (const { id, rect } of state.sub.rects || []) {
      toRemove.delete(id)
      let cover = subMap.get(id)
      if (!cover) {
        cover = createRect('#8482', '#8488')
        svg.appendChild(cover)
        subMap.set(id, cover)
      }
      cover.style.transition = state.isAnimated ? `all ${ANIMATE_DURATION} ease-in` : 'none'
      cover.style.opacity = state.isVisible ? '1' : '0'
      setRect(cover, rect)
    }
    for (const id of toRemove) {
      const cover = subMap.get(id)
      cover?.remove()
      subMap.delete(id)
    }
  })

  window.__VUE_INSPECTOR__ = client

  const dispose = () => {
    stopPinEffect()
    stopMainEffect()
    stopSubEffect()
    cleanupHover()
    cleanupClick()
    cleanupUnpin()
    cleanupPin()
    cleanupEnabled()
    cleanupDisabled()
    document.removeEventListener('scroll', refreshOverlay, true)
    window.removeEventListener('resize', refreshOverlay)
    closeOverlay()
    state.pinBox = undefined
    pinToolbar.dispose()
    container.remove()
    if (window.__VUE_INSPECTOR__ === client) delete window.__VUE_INSPECTOR__
    if (window[DISPOSE_KEY] === dispose) delete window[DISPOSE_KEY]
  }

  window[DISPOSE_KEY] = dispose
  return dispose
}

export function unmountOverlay(): void {
  window[DISPOSE_KEY]?.()
}
