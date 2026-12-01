(function () {
  const vd = window.vendetta;
  const metro = vd?.metro;
  const findByStoreName = metro?.findByStoreName;
  const findByProps = metro?.findByProps;
  const React = metro?.common?.React || window.React;
  const RN = metro?.common?.ReactNative || {};
  const storage = vd?.plugin?.storage || {};

  const ID_PREFIX = "fake-mobile-";
  const MAX_PER_CHANNEL = 50;
  let messageStore;
  let userStore;
  let selectedChannelStore;
  let originalGetMessages;
  let originalGetMessage;
  let patched = false;

  const defaults = () => {
    if (!Array.isArray(storage.entries)) storage.entries = [];
    if (typeof storage.enabled !== "boolean") storage.enabled = true;
  };

  const toast = (message) => {
    try {
      const showToast = findByProps?.("showToast")?.showToast;
      if (showToast) showToast(message);
      else console.log("[Fake Messages] " + message);
    } catch (_) { console.log("[Fake Messages] " + message); }
  };

  const entriesFor = (channelId) => (storage.entries || []).filter((entry) => entry.channelId === String(channelId));
  const getUser = (id) => {
    try { return userStore?.getUser?.(String(id)); } catch (_) { return null; }
  };

  function buildMessage(entry, base, user) {
    if (!user) return null;
    const fake = {
      id: entry.id,
      channel_id: entry.channelId,
      author: user,
      content: entry.content,
      timestamp: new Date(entry.timestamp),
      editedTimestamp: null,
      nonce: entry.id,
      state: "SENT",
      type: 0,
      flags: 0,
      pinned: false,
      tts: false,
      mentionEveryone: false,
      mentioned: false,
      mentions: [],
      mentionRoles: [],
      mentionChannels: [],
      attachments: [], embeds: [], reactions: [], components: [], stickers: [],
      stickerItems: [], soundboardSounds: [], codedLinks: [], giftCodes: [],
      messageSnapshots: [], poll: null, call: null, activity: null,
      interaction: null, interactionMetadata: null, application: null,
      applicationId: null, webhookId: undefined, blocked: false, ignored: false,
      nick: entry.authorName || user.globalName || user.username || null,
      colorString: null, member: undefined,
      referencedMessage: undefined, messageReference: undefined,
      _isFakeMobileMessage: true,
      getChannelId: () => entry.channelId,
      hasFlag: () => false,
      isEdited: () => false,
      isCommandType: () => false,
      canDeleteOwnMessage: () => false,
      isSystemDM: () => false,
      isFirstMessageInForumPost: () => false,
      isInteractionPlaceholder: () => false,
      isPoll: () => false,
      hasPotions: () => false,
      userHasReactedWithEmoji: () => false,
    };
    let result;
    if (base) {
      result = Object.create(Object.getPrototypeOf(base));
      Object.assign(result, base, fake);
    } else result = fake;
    result.getContentMessage = () => result;
    return result;
  }

  function wrapCollection(collection, channelId) {
    if (!collection || !entriesFor(channelId).length) return collection;
    const real = () => Array.isArray(collection._array) ? collection._array : [];
    const visible = () => {
      const entries = entriesFor(channelId);
      const hidden = new Set(entries.filter((e) => e.hiddenMessageId).map((e) => e.hiddenMessageId));
      const baseMessages = real().filter((message) => !hidden.has(message?.id));
      const fakes = entries.filter((e) => !e.hiddenMessageId)
        .map((e) => buildMessage(e, baseMessages[0] || null, getUser(e.authorId)))
        .filter(Boolean);
      return [...baseMessages, ...fakes].sort((a, b) => +new Date(a.timestamp) - +new Date(b.timestamp));
    };
    return new Proxy(collection, {
      get(target, prop, receiver) {
        if (prop === "_array") return visible();
        if (prop === "toArray") return visible;
        if (prop === Symbol.iterator) { const array = visible(); return array[Symbol.iterator].bind(array); }
        if (prop === "get") return (id) => visible().find((m) => m.id === id) || target.get?.(id);
        if (prop === "has") return (id) => visible().some((m) => m.id === id) || target.has?.(id);
        if (prop === "size" || prop === "length") return visible().length;
        if (["last", "first", "at", "forEach", "some", "every", "filter", "map", "find", "findIndex", "reduce", "indexOf", "includes", "keys", "values", "entries"].includes(String(prop))) {
          return (...args) => visible()[prop](...args);
        }
        return Reflect.get(target, prop, receiver);
      }
    });
  }

  function refresh() {
    try { messageStore?.emitChange?.(); } catch (_) {}
  }

  function patch() {
    if (patched) return;
    messageStore = findByStoreName?.("MessageStore");
    userStore = findByStoreName?.("UserStore");
    selectedChannelStore = findByStoreName?.("SelectedChannelStore");
    if (!messageStore || typeof messageStore.getMessages !== "function") {
      toast("MessageStore was not found on this Discord version.");
      return;
    }
    originalGetMessages = messageStore.getMessages.bind(messageStore);
    messageStore.getMessages = function (channelId) {
      const result = originalGetMessages(channelId);
      if (!storage.enabled || !channelId) return result;
      return wrapCollection(result, String(channelId));
    };
    if (typeof messageStore.getMessage === "function") {
      originalGetMessage = messageStore.getMessage.bind(messageStore);
      messageStore.getMessage = function (channelId, messageId) {
        if (storage.enabled) {
          const entry = entriesFor(channelId).find((e) => e.id === messageId && !e.hiddenMessageId);
          if (entry) {
            const base = originalGetMessages(channelId)?._array?.[0] || null;
            return buildMessage(entry, base, getUser(entry.authorId)) || originalGetMessage(channelId, messageId);
          }
        }
        return originalGetMessage(channelId, messageId);
      };
    }
    patched = true;
  }

  function unpatch() {
    if (!patched) return;
    if (originalGetMessages) messageStore.getMessages = originalGetMessages;
    if (originalGetMessage) messageStore.getMessage = originalGetMessage;
    originalGetMessages = originalGetMessage = null;
    patched = false;
  }

  const h = React?.createElement;
  function Settings() {
    const [channelId, setChannelId] = React.useState("");
    const [userId, setUserId] = React.useState("");
    const [content, setContent] = React.useState("");
    const [hideId, setHideId] = React.useState("");
    const [, redraw] = React.useReducer((x) => x + 1, 0);
    const Text = RN.Text;
    const TextInput = RN.TextInput;
    const ScrollView = RN.ScrollView;
    const View = RN.View;
    const Pressable = RN.Pressable || RN.TouchableOpacity;
    const currentChannel = channelId.trim() || selectedChannelStore?.getChannelId?.();
    const button = (label, action, danger) => h(Pressable, {
      onPress: action,
      style: { backgroundColor: danger ? "#b83232" : "#5865f2", padding: 12, borderRadius: 8, marginTop: 8 }
    }, h(Text, { style: { color: "white", fontWeight: "600", textAlign: "center" } }, label));
    const field = (value, setter, placeholder, multiline) => h(TextInput, {
      value, onChangeText: setter, placeholder, placeholderTextColor: "#999",
      multiline: !!multiline, style: { color: "#fff", backgroundColor: "#242629", padding: 11, borderRadius: 8, marginTop: 8, minHeight: multiline ? 84 : 42, textAlignVertical: multiline ? "top" : "center" }
    });
    const entries = storage.entries || [];
    const save = (next) => { storage.entries = next; redraw(); refresh(); };
    const add = () => {
      const channel = currentChannel;
      const user = getUser(userId.trim());
      if (!channel) return toast("Open a channel or enter its channel ID.");
      if (!user) return toast("User not found in cache. Open their profile or DM first.");
      if (!content.trim()) return toast("Enter message text first.");
      if (entriesFor(channel).filter((e) => !e.hiddenMessageId).length >= MAX_PER_CHANNEL) return toast("Maximum 50 fake messages per channel.");
      save([...entries, { id: ID_PREFIX + Date.now() + "-" + Math.random().toString(36).slice(2, 7), channelId: String(channel), authorId: String(user.id), authorName: user.globalName || user.username, content: content.trim(), timestamp: Date.now() }]);
      setContent(""); toast("Added locally. Nothing was sent to Discord.");
    };
    const hide = () => {
      const channel = currentChannel;
      if (!channel || !hideId.trim()) return toast("Enter a channel and message ID.");
      save([...entries, { id: ID_PREFIX + "hide-" + Date.now(), channelId: String(channel), authorId: "", content: "", timestamp: Date.now(), hiddenMessageId: hideId.trim() }]);
      setHideId(""); toast("Message hidden on this device only.");
    };
    return h(ScrollView, { style: { flex: 1 }, contentContainerStyle: { padding: 16, paddingBottom: 40 } },
      h(Text, { style: { color: "white", fontSize: 22, fontWeight: "700" } }, "Fake Messages"),
      h(Text, { style: { color: "#aaa", marginTop: 6 } }, "Local-only visual changes. Fake messages are visible only on this device and are never sent to Discord."),
      h(Pressable, { onPress: () => { storage.enabled = storage.enabled === false; redraw(); refresh(); }, style: { padding: 12, backgroundColor: "#303338", borderRadius: 8, marginTop: 14 } },
        h(Text, { style: { color: "white" } }, "Fake messages: " + (storage.enabled === false ? "OFF" : "ON") + " (tap to toggle" + ")")),
      h(Text, { style: { color: "white", fontSize: 17, fontWeight: "700", marginTop: 18 } }, "Add a fake message"),
      field(channelId, setChannelId, "Channel ID (blank = current channel)"),
      field(userId, setUserId, "Author's Discord user ID"),
      field(content, setContent, "Message content", true),
      button("Add fake message", add),
      h(Text, { style: { color: "white", fontSize: 17, fontWeight: "700", marginTop: 22 } }, "Hide a real message locally"),
      field(hideId, setHideId, "Message ID to hide"),
      button("Hide message on this device", hide),
      h(Text, { style: { color: "white", fontSize: 17, fontWeight: "700", marginTop: 22 } }, "Saved entries (" + entries.length + ")"),
      ...entries.map((entry) => h(View, { key: entry.id, style: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#444" } },
        h(Text, { style: { color: "white" } }, entry.hiddenMessageId ? "Hidden message " + entry.hiddenMessageId : (entry.authorName || entry.authorId) + ": " + entry.content),
        button("Remove", () => save(entries.filter((e) => e.id !== entry.id), false), true)
      )),
      entries.length ? button("Clear all entries", () => { save([]); toast("All local entries cleared."); }, true) : null
    );
  }

  defaults();
  exports.default = {
    onLoad() { defaults(); patch(); console.log("[Fake Messages] Kettu/Vendetta-compatible plugin loaded (local only)."); },
    onUnload() { unpatch(); },
    settings: Settings
  };
})();
