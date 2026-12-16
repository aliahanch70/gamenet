export type DeviceKey = 'desktop' | 'tablet' | 'mobile'
export type Align = 'right' | 'center' | 'left'
export type ShadowKey = 'none' | 'sm' | 'md' | 'lg'

export type SectionStyle = {
  bgType: 'none' | 'color' | 'gradient' | 'image'
  bgColor: string
  gradFrom: string
  gradTo: string
  gradAngle: number
  bgImage: string
  bgOverlay: number
  bgSize: 'cover' | 'contain'
  textColor: string
  accent: string
  padTop: number
  padBottom: number
  padX: number
  marginTop: number
  marginBottom: number
  maxWidth: number
  minHeight: number
  radius: number
  borderW: number
  borderColor: string
  shadow: ShadowKey
  align: Align
  columns: number
  gap: number
  fontFamily: string
  fontSize: number
  /* responsive */
  hideTablet: boolean
  hideMobile: boolean
  columnsTablet: number
  columnsMobile: number
  padTopMobile: number
  padBottomMobile: number
  padXMobile: number
  fontSizeMobile: number
  alignMobile: Align | ''
}

export type Section = {
  id: string
  type: string
  name: string
  enabled: boolean
  props: Record<string, any>
  style: SectionStyle
}

export type PageConfig = {
  version: 1
  sections: Section[]
  settings: {
    pageBg: string
    fontFamily: string
  }
}

export const newSectionId = () =>
  's' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3)
