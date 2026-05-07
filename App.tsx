import { StatusBar } from 'expo-status-bar'
import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system/legacy'
import * as ImagePicker from 'expo-image-picker'
import * as Sharing from 'expo-sharing'
import AsyncStorage from '@react-native-async-storage/async-storage'
import TextRecognition from '@react-native-ml-kit/text-recognition'
import { format, parseISO } from 'date-fns'
import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Image,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'

type Tab = 'home' | 'diary'
type RepeatType = 'once' | 'weekly' | 'monthly' | 'yearly'
type WeatherCondition = 'sunny' | 'cloudy' | 'rainy' | 'windy'

type Weather = {
  temperature: number
  condition: WeatherCondition
  windLevel: number
  updatedAt: string
}

type Reminder = {
  id: string
  title: string
  content: string
  dateTime: string
  repeat: RepeatType
  enabled: boolean
  dismissedDates: string[]
  createdAt: string
}

type QuantumRecord = {
  id: string
  time: string
  person: string
  note: string
  createdAt: string
}

type SpecialPerson = {
  id: string
  name: string
  note: string
  avatar?: string
  createdAt: string
}

type DiaryEntry = {
  id: string
  title: string
  content: string
  question?: string
  personIds: string[]
  images: string[]
  createdAt: string
  updatedAt: string
}

type AppData = {
  weather: Weather
  reminders: Reminder[]
  quantumRecords: QuantumRecord[]
  specialPeople: SpecialPerson[]
  diaries: DiaryEntry[]
}

const STORAGE_KEY = 'xiaoman7-ios-data-v1'
const dailyQuestions = [
  '今天最开心的一件事是什么？',
  '今天想起了谁？',
  '今天最想感谢的人是谁？',
  '今天有没有什么小遗憾？',
]

const nowDateInput = () => format(new Date(), "yyyy-MM-dd'T'HH:mm")
const dateKey = (value = new Date()) => format(value, 'yyyy-MM-dd')
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const pickQuestion = () => dailyQuestions[new Date().getDate() % dailyQuestions.length]

const generateWeather = (): Weather => {
  const month = new Date().getMonth() + 1
  const warm = month >= 5 && month <= 9
  const base = warm ? 28 : 18
  const options: WeatherCondition[] = ['sunny', 'cloudy', 'rainy', 'windy']
  return {
    temperature: base + (Math.floor(Math.random() * 6) - 2),
    condition: options[Math.floor(Math.random() * options.length)],
    windLevel: Math.floor(Math.random() * 4) + 1,
    updatedAt: new Date().toISOString(),
  }
}

const weatherLabel = (condition: WeatherCondition) =>
  condition === 'sunny'
    ? '晴'
    : condition === 'cloudy'
      ? '多云'
      : condition === 'rainy'
        ? '雨'
        : '风'

const clothingSuggestion = (weather: Weather) => {
  const top =
    weather.temperature >= 28
      ? '短袖'
      : weather.temperature >= 22
        ? '薄长袖'
        : weather.temperature >= 16
          ? '卫衣'
          : '外套+打底'
  const outer = weather.windLevel >= 3 || weather.condition === 'rainy' ? '薄外套' : '可不加外套'
  return `今日${weather.temperature}℃，${weatherLabel(weather.condition)}，风力${weather.windLevel}级，建议穿${top}+${outer}。`
}

const reminderDue = (reminder: Reminder, now = new Date()) => {
  if (!reminder.enabled) return false
  const target = parseISO(reminder.dateTime)
  if (Number.isNaN(target.getTime())) return false
  if (target.getTime() > now.getTime()) return false

  switch (reminder.repeat) {
    case 'once':
      return dateKey(target) === dateKey(now)
    case 'weekly':
      return target.getDay() === now.getDay()
    case 'monthly':
      return target.getDate() === now.getDate()
    case 'yearly':
      return target.getDate() === now.getDate() && target.getMonth() === now.getMonth()
  }
}

const summarize = (name: string, diaries: DiaryEntry[]) => {
  if (!diaries.length) return `你和${name}还没有关联日记，等你记录第一条回忆。`
  const sorted = [...diaries].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const first = format(new Date(sorted[sorted.length - 1].createdAt), 'M月d日')
  const latest = format(new Date(sorted[0].createdAt), 'M月d日')
  return `你与${name}共关联${diaries.length}篇日记，记录跨度为${first}到${latest}，内容多为日常点滴与陪伴。`
}

async function copyToAppFile(uri: string, prefix: string) {
  if (!FileSystem.documentDirectory) return uri
  const target = `${FileSystem.documentDirectory}${prefix}-${uid()}.jpg`
  await FileSystem.copyAsync({ from: uri, to: target })
  return target
}

export default function App() {
  const [tab, setTab] = useState<Tab>('home')
  const [homeView, setHomeView] = useState<'home' | 'quantum'>('home')
  const [weather, setWeather] = useState<Weather>(generateWeather())
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [quantumRecords, setQuantumRecords] = useState<QuantumRecord[]>([])
  const [specialPeople, setSpecialPeople] = useState<SpecialPerson[]>([])
  const [diaries, setDiaries] = useState<DiaryEntry[]>([])
  const [summary, setSummary] = useState('')
  const [notice, setNotice] = useState('')

  const [reminderForm, setReminderForm] = useState({
    title: '',
    content: '',
    dateTime: nowDateInput(),
    repeat: 'once' as RepeatType,
  })
  const [quantumForm, setQuantumForm] = useState({
    id: '',
    time: nowDateInput(),
    person: '',
    note: '',
  })
  const [personForm, setPersonForm] = useState({
    id: '',
    name: '',
    note: '',
    avatar: '',
  })
  const [diaryForm, setDiaryForm] = useState({
    id: '',
    title: '',
    content: '',
    question: pickQuestion(),
    personIds: [] as string[],
    images: [] as string[],
  })
  const [showGallery, setShowGallery] = useState(false)
  const [ocrBusy, setOcrBusy] = useState(false)

  useEffect(() => {
    ;(async () => {
      const raw = await AsyncStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const data = JSON.parse(raw) as AppData
      setWeather(data.weather ?? generateWeather())
      setReminders(data.reminders ?? [])
      setQuantumRecords(data.quantumRecords ?? [])
      setSpecialPeople(data.specialPeople ?? [])
      setDiaries(data.diaries ?? [])
    })()
  }, [])

  useEffect(() => {
    const payload: AppData = { weather, reminders, quantumRecords, specialPeople, diaries }
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  }, [weather, reminders, quantumRecords, specialPeople, diaries])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 1600)
    return () => clearTimeout(timer)
  }, [notice])

  const todayCards = useMemo(() => {
    const now = new Date()
    const cards: { id: string; text: string; dynamic?: boolean }[] = []
    if (now.getMonth() === 6 && now.getDate() === 2) cards.push({ id: 'birthday', text: '小满，生日快乐🎂' })
    if (now.getDay() === 3) cards.push({ id: 'wednesday', text: '今日可以进行面包和雨水预测啦' })
    reminders
      .filter((r) => reminderDue(r, now) && !r.dismissedDates.includes(dateKey(now)))
      .forEach((r) => cards.push({ id: r.id, text: `${r.title}：${r.content}`, dynamic: true }))
    return cards
  }, [reminders])

  const saveReminder = () => {
    if (!reminderForm.title.trim()) return
    const reminder: Reminder = {
      id: uid(),
      title: reminderForm.title,
      content: reminderForm.content || '记得完成这件事',
      dateTime: reminderForm.dateTime,
      repeat: reminderForm.repeat,
      enabled: true,
      dismissedDates: [],
      createdAt: new Date().toISOString(),
    }
    setReminders((prev) => [reminder, ...prev])
    setReminderForm({ title: '', content: '', dateTime: nowDateInput(), repeat: 'once' })
    setNotice('提醒保存成功')
  }

  const dismissCard = (id: string) => {
    const today = dateKey()
    setReminders((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, dismissedDates: [...item.dismissedDates, today] } : item,
      ),
    )
  }

  const saveQuantum = () => {
    if (!quantumForm.person.trim()) return
    const record: QuantumRecord = {
      id: quantumForm.id || uid(),
      time: quantumForm.time,
      person: quantumForm.person,
      note: quantumForm.note,
      createdAt:
        quantumRecords.find((r) => r.id === quantumForm.id)?.createdAt ?? new Date().toISOString(),
    }
    setQuantumRecords((prev) =>
      [...prev.filter((item) => item.id !== record.id), record].sort((a, b) =>
        b.time.localeCompare(a.time),
      ),
    )
    setQuantumForm({ id: '', time: nowDateInput(), person: '', note: '' })
    setNotice('量子纠缠记录已保存')
  }

  const pickDiaryImages = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) {
      Alert.alert('权限提示', '需要相册权限才能上传图片。')
      return
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      allowsMultipleSelection: true,
      quality: 0.85,
    })
    if (result.canceled) return

    const copied = await Promise.all(result.assets.map((asset) => copyToAppFile(asset.uri, 'diary')))
    setDiaryForm((prev) => ({ ...prev, images: [...prev.images, ...copied] }))
  }

  const recognizeImageToDiary = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) {
      Alert.alert('权限提示', '需要相册权限才能识别图片文字。')
      return
    }

    const picked = await ImagePicker.launchImageLibraryAsync({
      quality: 1,
      allowsEditing: true,
      mediaTypes: ['images'],
    })
    if (picked.canceled) return

    setOcrBusy(true)
    try {
      const result = await TextRecognition.recognize(picked.assets[0].uri)
      const blocks = (result as { blocks?: Array<{ text?: string }> }).blocks ?? []
      const merged = blocks
        .map((item) => item.text?.trim() ?? '')
        .filter(Boolean)
        .join('\n')
      const finalText = merged || '（未识别到可用文字）'
      setDiaryForm((prev) => ({
        ...prev,
        content: `${prev.content}\n${finalText}`.trim(),
      }))
      setNotice('图片转文字完成')
    } catch {
      Alert.alert('OCR失败', '离线识别失败，请换一张更清晰的图片重试。')
    } finally {
      setOcrBusy(false)
    }
  }

  const pickAvatar = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) {
      Alert.alert('权限提示', '需要相册权限才能上传头像。')
      return
    }
    const result = await ImagePicker.launchImageLibraryAsync({ quality: 0.85 })
    if (result.canceled) return
    const uri = await copyToAppFile(result.assets[0].uri, 'avatar')
    setPersonForm((prev) => ({ ...prev, avatar: uri }))
  }

  const saveDiary = () => {
    if (!diaryForm.title.trim() && !diaryForm.content.trim()) return
    const now = new Date().toISOString()
    const item: DiaryEntry = {
      id: diaryForm.id || uid(),
      title: diaryForm.title || '未命名日记',
      content: diaryForm.content,
      question: diaryForm.question,
      personIds: diaryForm.personIds,
      images: diaryForm.images,
      createdAt: diaries.find((d) => d.id === diaryForm.id)?.createdAt ?? now,
      updatedAt: now,
    }
    setDiaries((prev) =>
      [...prev.filter((d) => d.id !== item.id), item].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    )
    setDiaryForm({
      id: '',
      title: '',
      content: '',
      question: pickQuestion(),
      personIds: [],
      images: [],
    })
    setNotice('日记保存成功')
  }

  const savePerson = () => {
    if (!personForm.name.trim()) return
    const person: SpecialPerson = {
      id: personForm.id || uid(),
      name: personForm.name,
      note: personForm.note,
      avatar: personForm.avatar || undefined,
      createdAt:
        specialPeople.find((p) => p.id === personForm.id)?.createdAt ?? new Date().toISOString(),
    }
    setSpecialPeople((prev) =>
      [...prev.filter((p) => p.id !== person.id), person].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    )
    setPersonForm({ id: '', name: '', note: '', avatar: '' })
    setNotice('特别的人保存成功')
  }

  const exportBackup = async () => {
    if (!FileSystem.documentDirectory) return
    const payload: AppData = { weather, reminders, quantumRecords, specialPeople, diaries }
    const backupPath = `${FileSystem.documentDirectory}xiaoman7-backup-${dateKey()}.json`
    await FileSystem.writeAsStringAsync(backupPath, JSON.stringify(payload, null, 2))
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(backupPath)
    }
    setNotice('备份导出完成')
  }

  const importBackup = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: 'application/json' })
    if (result.canceled) return
    const content = await FileSystem.readAsStringAsync(result.assets[0].uri)
    const parsed = JSON.parse(content) as AppData
    setWeather(parsed.weather ?? generateWeather())
    setReminders(parsed.reminders ?? [])
    setQuantumRecords(parsed.quantumRecords ?? [])
    setSpecialPeople(parsed.specialPeople ?? [])
    setDiaries(parsed.diaries ?? [])
    setNotice('备份导入成功')
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="light" />
      <View style={styles.nav}>
        <Pressable style={[styles.navBtn, tab === 'home' && styles.navActive]} onPress={() => setTab('home')}>
          <Text style={styles.navTxt}>首页</Text>
        </Pressable>
        <Pressable style={[styles.navBtn, tab === 'diary' && styles.navActive]} onPress={() => setTab('diary')}>
          <Text style={styles.navTxt}>日记</Text>
        </Pressable>
      </View>

      {!!notice && <Text style={styles.notice}>{notice}</Text>}

      {tab === 'home' && homeView === 'home' && (
        <ScrollView style={styles.wrap} contentContainerStyle={styles.gap}>
          <View style={styles.card}>
            <Text style={styles.title}>重庆九龙坡天气</Text>
            <Text style={styles.big}>{weather.temperature}℃ · {weatherLabel(weather.condition)}</Text>
            <Text>风力 {weather.windLevel} 级</Text>
            <Text>更新于 {format(new Date(weather.updatedAt), 'HH:mm')}</Text>
            <Pressable style={styles.btn} onPress={() => setWeather(generateWeather())}>
              <Text style={styles.btnTxt}>刷新天气</Text>
            </Pressable>
          </View>

          <View style={styles.card}>
            <Text style={styles.title}>穿衣提醒</Text>
            <Text style={styles.strong}>{clothingSuggestion(weather)}</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.title}>每日卡片</Text>
            {todayCards.map((card) => (
              <View key={card.id} style={styles.listItem}>
                <Text style={{ flex: 1 }}>{card.text}</Text>
                {card.dynamic && (
                  <Pressable style={styles.miniBtn} onPress={() => dismissCard(card.id)}>
                    <Text>关闭</Text>
                  </Pressable>
                )}
              </View>
            ))}
            {todayCards.length === 0 && <Text>今日暂无提醒</Text>}

            <TextInput
              style={styles.input}
              placeholder="提醒标题"
              value={reminderForm.title}
              onChangeText={(text) => setReminderForm((prev) => ({ ...prev, title: text }))}
            />
            <TextInput
              style={styles.input}
              placeholder="提醒内容"
              value={reminderForm.content}
              onChangeText={(text) => setReminderForm((prev) => ({ ...prev, content: text }))}
            />
            <TextInput
              style={styles.input}
              placeholder="时间格式: 2026-05-07T14:30"
              value={reminderForm.dateTime}
              onChangeText={(text) => setReminderForm((prev) => ({ ...prev, dateTime: text }))}
            />
            <View style={styles.row}>
              {(['once', 'weekly', 'monthly', 'yearly'] as RepeatType[]).map((repeat) => (
                <Pressable
                  key={repeat}
                  style={[styles.chip, reminderForm.repeat === repeat && styles.chipActive]}
                  onPress={() => setReminderForm((prev) => ({ ...prev, repeat }))}
                >
                  <Text style={reminderForm.repeat === repeat ? styles.chipTxtActive : undefined}>
                    {repeat === 'once' ? '单次' : repeat === 'weekly' ? '每周' : repeat === 'monthly' ? '每月' : '每年'}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable style={styles.btn} onPress={saveReminder}>
              <Text style={styles.btnTxt}>添加提醒</Text>
            </Pressable>
          </View>

          <View style={styles.card}>
            <Text style={styles.title}>量子纠缠</Text>
            <Text>记录“在什么时间点想起某人”</Text>
            <Pressable style={styles.btn} onPress={() => setHomeView('quantum')}>
              <Text style={styles.btnTxt}>进入量子纠缠</Text>
            </Pressable>
          </View>
        </ScrollView>
      )}

      {tab === 'home' && homeView === 'quantum' && (
        <ScrollView style={styles.wrap} contentContainerStyle={styles.gap}>
          <View style={styles.card}>
            <Text style={styles.title}>量子纠缠记录</Text>
            <TextInput
              style={styles.input}
              placeholder="时间格式: 2026-05-07T14:30"
              value={quantumForm.time}
              onChangeText={(text) => setQuantumForm((prev) => ({ ...prev, time: text }))}
            />
            <TextInput
              style={styles.input}
              placeholder="想起的人"
              value={quantumForm.person}
              onChangeText={(text) => setQuantumForm((prev) => ({ ...prev, person: text }))}
            />
            <TextInput
              style={styles.input}
              placeholder="备注（可选）"
              value={quantumForm.note}
              onChangeText={(text) => setQuantumForm((prev) => ({ ...prev, note: text }))}
            />
            <View style={styles.row}>
              <Pressable style={styles.btn} onPress={saveQuantum}>
                <Text style={styles.btnTxt}>保存</Text>
              </Pressable>
              <Pressable style={styles.btnLight} onPress={() => setHomeView('home')}>
                <Text>返回首页</Text>
              </Pressable>
            </View>
            {quantumRecords.map((item) => (
              <View key={item.id} style={styles.listItem}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.strong}>{item.person}</Text>
                  <Text>{item.note || '无备注'}</Text>
                  <Text style={styles.small}>{item.time}</Text>
                </View>
                <View style={styles.row}>
                  <Pressable style={styles.miniBtn} onPress={() => setQuantumForm({ id: item.id, time: item.time, person: item.person, note: item.note })}>
                    <Text>编辑</Text>
                  </Pressable>
                  <Pressable style={styles.miniBtnDanger} onPress={() => setQuantumRecords((prev) => prev.filter((q) => q.id !== item.id))}>
                    <Text style={{ color: '#fff' }}>删</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      )}

      {tab === 'diary' && (
        <ScrollView style={styles.wrap} contentContainerStyle={styles.gap}>
          <View style={styles.card}>
            <Text style={styles.title}>新建日记</Text>
            <Text style={styles.strong}>每日问题：{diaryForm.question}</Text>
            <TextInput
              style={styles.input}
              placeholder="日记标题"
              value={diaryForm.title}
              onChangeText={(text) => setDiaryForm((prev) => ({ ...prev, title: text }))}
            />
            <TextInput
              style={[styles.input, styles.textarea]}
              multiline
              placeholder="记录今天的心情..."
              value={diaryForm.content}
              onChangeText={(text) => setDiaryForm((prev) => ({ ...prev, content: text }))}
            />
            <View style={styles.row}>
              <Pressable style={styles.btnLight} onPress={() => void pickDiaryImages()}>
                <Text>上传图片</Text>
              </Pressable>
              <Pressable style={styles.btnLight} onPress={() => void recognizeImageToDiary()}>
                <Text>{ocrBusy ? '识别中...' : '图片转文字'}</Text>
              </Pressable>
            </View>
            <View style={styles.rowWrap}>
              {specialPeople.map((person) => {
                const active = diaryForm.personIds.includes(person.id)
                return (
                  <Pressable
                    key={person.id}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() =>
                      setDiaryForm((prev) => ({
                        ...prev,
                        personIds: active
                          ? prev.personIds.filter((id) => id !== person.id)
                          : [...prev.personIds, person.id],
                      }))
                    }
                  >
                    <Text style={active ? styles.chipTxtActive : undefined}>{person.name}</Text>
                  </Pressable>
                )
              })}
            </View>
            <View style={styles.rowWrap}>
              {diaryForm.images.map((uri) => (
                <View key={uri} style={styles.imageWrap}>
                  <Image source={{ uri }} style={styles.image} />
                  <Pressable
                    style={styles.miniBtnDanger}
                    onPress={() =>
                      setDiaryForm((prev) => ({ ...prev, images: prev.images.filter((img) => img !== uri) }))
                    }
                  >
                    <Text style={{ color: '#fff' }}>删</Text>
                  </Pressable>
                </View>
              ))}
            </View>
            <View style={styles.row}>
              <Pressable style={styles.btn} onPress={saveDiary}>
                <Text style={styles.btnTxt}>{diaryForm.id ? '更新日记' : '保存日记'}</Text>
              </Pressable>
              <Pressable style={styles.btnLight} onPress={() => setShowGallery((prev) => !prev)}>
                <Text>{showGallery ? '关闭片羽集' : '打开片羽集'}</Text>
              </Pressable>
            </View>
          </View>

          {showGallery && (
            <View style={styles.card}>
              <Text style={styles.title}>片羽集</Text>
              <View style={styles.rowWrap}>
                {diaries.flatMap((diary) =>
                  diary.images.map((uri) => (
                    <Pressable key={`${diary.id}-${uri}`} onPress={() => setDiaryForm({ id: diary.id, title: diary.title, content: diary.content, question: diary.question ?? pickQuestion(), personIds: diary.personIds, images: diary.images })}>
                      <Image source={{ uri }} style={styles.galleryImage} />
                    </Pressable>
                  )),
                )}
              </View>
            </View>
          )}

          <View style={styles.card}>
            <Text style={styles.title}>特别的人</Text>
            <TextInput
              style={styles.input}
              placeholder="姓名"
              value={personForm.name}
              onChangeText={(text) => setPersonForm((prev) => ({ ...prev, name: text }))}
            />
            <TextInput
              style={styles.input}
              placeholder="备注"
              value={personForm.note}
              onChangeText={(text) => setPersonForm((prev) => ({ ...prev, note: text }))}
            />
            <View style={styles.row}>
              <Pressable style={styles.btnLight} onPress={() => void pickAvatar()}>
                <Text>上传头像</Text>
              </Pressable>
              <Pressable style={styles.btn} onPress={savePerson}>
                <Text style={styles.btnTxt}>{personForm.id ? '更新人物' : '保存人物'}</Text>
              </Pressable>
            </View>
            {personForm.avatar ? <Image source={{ uri: personForm.avatar }} style={styles.avatar} /> : null}
            {specialPeople.map((person) => (
              <View key={person.id} style={styles.listItem}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  {person.avatar ? <Image source={{ uri: person.avatar }} style={styles.avatarSmall} /> : <View style={styles.avatarSmallFallback}><Text style={{ color: '#fff' }}>{person.name.slice(0, 1)}</Text></View>}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.strong}>{person.name}</Text>
                    <Text>{person.note || '无备注'}</Text>
                  </View>
                </View>
                <View style={styles.row}>
                  <Pressable style={styles.miniBtn} onPress={() => setPersonForm({ id: person.id, name: person.name, note: person.note, avatar: person.avatar ?? '' })}>
                    <Text>编辑</Text>
                  </Pressable>
                  <Pressable style={styles.miniBtn} onPress={() => setSummary(summarize(person.name, diaries.filter((d) => d.personIds.includes(person.id))))}>
                    <Text>AI总结</Text>
                  </Pressable>
                  <Pressable style={styles.miniBtnDanger} onPress={() => setSpecialPeople((prev) => prev.filter((p) => p.id !== person.id))}>
                    <Text style={{ color: '#fff' }}>删</Text>
                  </Pressable>
                </View>
              </View>
            ))}
            {!!summary && <Text style={styles.summary}>{summary}</Text>}
          </View>

          <View style={styles.card}>
            <Text style={styles.title}>日记列表</Text>
            {diaries.map((diary) => (
              <View key={diary.id} style={styles.listItem}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.strong}>{diary.title}</Text>
                  <Text style={styles.small}>{format(new Date(diary.createdAt), 'yyyy-MM-dd HH:mm')}</Text>
                  <Text style={styles.small}>关联{diary.personIds.length}人 · 图片{diary.images.length}张</Text>
                </View>
                <View style={styles.row}>
                  <Pressable
                    style={styles.miniBtn}
                    onPress={() =>
                      setDiaryForm({
                        id: diary.id,
                        title: diary.title,
                        content: diary.content,
                        question: diary.question ?? pickQuestion(),
                        personIds: diary.personIds,
                        images: diary.images,
                      })
                    }
                  >
                    <Text>编辑</Text>
                  </Pressable>
                  <Pressable style={styles.miniBtnDanger} onPress={() => setDiaries((prev) => prev.filter((d) => d.id !== diary.id))}>
                    <Text style={{ color: '#fff' }}>删</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.title}>本地备份</Text>
            <View style={styles.row}>
              <Pressable style={styles.btn} onPress={() => void exportBackup()}>
                <Text style={styles.btnTxt}>导出备份</Text>
              </Pressable>
              <Pressable style={styles.btnLight} onPress={() => void importBackup()}>
                <Text>导入备份</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff0ef' },
  nav: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 12,
    marginTop: 8,
    backgroundColor: '#df3f47',
    borderRadius: 16,
    padding: 8,
  },
  navBtn: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderRadius: 12,
    alignItems: 'center',
    paddingVertical: 10,
  },
  navActive: { backgroundColor: 'rgba(255,255,255,0.4)' },
  navTxt: { color: '#fff', fontWeight: '700' },
  wrap: { flex: 1, paddingHorizontal: 12, marginTop: 8 },
  gap: { gap: 10, paddingBottom: 40 },
  notice: {
    marginHorizontal: 12,
    marginTop: 8,
    backgroundColor: '#b5262f',
    color: '#fff',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    textAlign: 'center',
  },
  card: {
    backgroundColor: '#fff9f9',
    borderWidth: 1,
    borderColor: '#f6cdcf',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  title: { color: '#8b1f27', fontWeight: '700', fontSize: 18 },
  strong: { color: '#8d232a', fontWeight: '700' },
  big: { color: '#9f1f28', fontWeight: '700', fontSize: 24 },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#f1c4c7',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  textarea: { minHeight: 120, textAlignVertical: 'top' },
  btn: {
    backgroundColor: '#d93d45',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  btnTxt: { color: '#fff', fontWeight: '700', textAlign: 'center' },
  btnLight: {
    backgroundColor: '#ffe6e7',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowWrap: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#f0b6ba',
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipActive: { backgroundColor: '#d93d45', borderColor: '#d93d45' },
  chipTxtActive: { color: '#fff' },
  listItem: {
    borderWidth: 1,
    borderColor: '#f2d6d8',
    borderRadius: 10,
    padding: 8,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  miniBtn: {
    backgroundColor: '#ffe9ea',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  miniBtnDanger: {
    backgroundColor: '#cf3840',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  imageWrap: { gap: 6, alignItems: 'center' },
  image: { width: 78, height: 78, borderRadius: 8 },
  galleryImage: { width: 105, height: 140, borderRadius: 8 },
  avatar: { width: 80, height: 80, borderRadius: 40 },
  avatarSmall: { width: 38, height: 38, borderRadius: 19 },
  avatarSmallFallback: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#d93d45',
    alignItems: 'center',
    justifyContent: 'center',
  },
  summary: {
    backgroundColor: '#fff3f3',
    borderRadius: 10,
    padding: 10,
    color: '#7f1e25',
  },
  small: { color: '#5f5f5f', fontSize: 12 },
})
