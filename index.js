(function () {
  var metro = vendetta.metro;
  var FluxDispatcher = metro.common.FluxDispatcher;
  var UserStore = metro.findByStoreName("UserStore");
  var registerCommand = vendetta.commands.registerCommand;
  var showToast = vendetta.ui.toasts.showToast;

  var EPOCH = 1420070400000;
  var seq = 0;
  var fakes = []; // { id, channelId }
  var unregister = [];

  function snowflake(ms) {
    try {
      var n = ((BigInt(ms) - BigInt(EPOCH)) << BigInt(22)) | BigInt(seq++ % 4096);
      return n.toString();
    } catch (e) {
      return String(ms) + String(seq++);
    }
  }

  function toast(text) {
    try { showToast(text); } catch (e) {}
  }

  function authorOf(user) {
    return {
      id: user.id,
      username: user.username,
      discriminator: user.discriminator || "0",
      avatar: user.avatar,
      global_name: user.globalName || null,
      bot: !!user.bot,
      public_flags: user.publicFlags || 0,
    };
  }

  function arg(args, name) {
    for (var i = 0; i < args.length; i++) if (args[i].name === name) return args[i].value;
    return undefined;
  }

  function parseDuration(str) {
    if (!str) return 0;
    var p = String(str).split(":").map(Number);
    if (p.some(isNaN)) return 0;
    return p.length === 1 ? p[0] : p[0] * 60 + p[1];
  }

  function insert(channelId, msg) {
    FluxDispatcher.dispatch({
      type: "MESSAGE_CREATE",
      channelId: channelId,
      message: msg,
      optimistic: false,
      isPushNotification: false,
    });
    fakes.push({ id: msg.id, channelId: channelId });
  }

  function baseMessage(channelId, authorUser, ts) {
    return {
      id: snowflake(ts),
      type: 0,
      content: "",
      channel_id: channelId,
      author: authorOf(authorUser),
      attachments: [],
      embeds: [],
      mentions: [],
      mention_roles: [],
      mention_everyone: false,
      pinned: false,
      tts: false,
      timestamp: new Date(ts).toISOString(),
      edited_timestamp: null,
      flags: 0,
      components: [],
    };
  }

  function opt(name, description, type, required) {
    return {
      name: name, displayName: name,
      description: description, displayDescription: description,
      type: type, required: !!required,
    };
  }

  function command(def) {
    var cmd = Object.assign({
      displayName: def.name,
      displayDescription: def.description,
      applicationId: "-1",
      inputType: 1,
      type: 1,
    }, def);
    unregister.push(registerCommand(cmd));
  }

  // type 3 = STRING, 4 = INTEGER, 5 = BOOLEAN, 6 = USER
  command({
    name: "fakemessage",
    description: "Insert a fake message from a user (only you can see it)",
    options: [
      opt("user", "Who should appear to have sent it", 6, true),
      opt("content", "Message text", 3, true),
      opt("minutes-ago", "Show an older timestamp (does not reorder the chat)", 4, false),
    ],
    execute: function (args, ctx) {
      var user = UserStore.getUser(arg(args, "user"));
      if (!user) return toast("FakeMessage: user not found in cache");
      var ago = Number(arg(args, "minutes-ago")) || 0;
      var content = String(arg(args, "content"));
      var msg = baseMessage(ctx.channel.id, user, Date.now() - ago * 60000);
      msg.content = content;
      var re = /<@!?(\d+)>/g, m, seen = {};
      while ((m = re.exec(content))) {
        var u = UserStore.getUser(m[1]);
        if (u && !seen[u.id]) { seen[u.id] = 1; msg.mentions.push(authorOf(u)); }
      }
      insert(ctx.channel.id, msg);
    },
  });

  command({
    name: "fakecall",
    description: "Insert a fake call log entry in a DM (only you can see it)",
    options: [
      opt("user", "The other person", 6, true),
      opt("duration", "Call length as m:ss, e.g. 5:12", 3, false),
      opt("missed", "Show as a missed call", 5, false),
    ],
    execute: function (args, ctx) {
      var user = UserStore.getUser(arg(args, "user"));
      var me = UserStore.getCurrentUser();
      if (!user) return toast("FakeMessage: user not found in cache");
      var secs = parseDuration(arg(args, "duration"));
      var missed = !!arg(args, "missed");
      var start = Date.now() - secs * 1000;
      var msg = baseMessage(ctx.channel.id, user, start);
      msg.type = 3;
      msg.call = {
        participants: missed ? [user.id] : [user.id, me.id],
        ended_timestamp: new Date(start + secs * 1000).toISOString(),
      };
      insert(ctx.channel.id, msg);
    },
  });

  command({
    name: "fakeclear",
    description: "Remove every fake message and call inserted this session",
    options: [],
    execute: function () {
      var n = fakes.length;
      clearAll();
      toast("FakeMessage: removed " + n);
    },
  });

  function clearAll() {
    fakes.forEach(function (f) {
      FluxDispatcher.dispatch({ type: "MESSAGE_DELETE", id: f.id, channelId: f.channelId });
    });
    fakes = [];
  }

  return {
    onUnload: function () {
      clearAll();
      unregister.forEach(function (u) { try { u(); } catch (e) {} });
      unregister = [];
    },
  };
})()
