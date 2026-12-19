// Fake interaction Discord untuk tes Dragneel Chess.
//
// Setiap method mencatat payload ke `calls` supaya tes bisa memeriksa embed,
// komponen, dan file yang dikirim tanpa perlu koneksi ke Discord.

function recorder() {
  const calls = [];
  const push = name => async payload => {
    calls.push({ name, payload });
    return {
      id: 'msg-' + calls.length,
      edit: async edited => { calls.push({ name: 'messageEdit', payload: edited }); },
    };
  };
  return {
    calls,
    reply: push('reply'),
    followUp: push('followUp'),
    update: push('update'),
    editReply: push('editReply'),
    deferUpdate: push('deferUpdate'),
    showModal: async modal => { calls.push({ name: 'showModal', payload: modal }); },
  };
}

function baseInteraction({ userId = '111', channelId = 'chan-1', messageId = 'msg-1', guildId = 'guild-1' } = {}) {
  const rec = recorder();
  return {
    ...rec,
    user: { id: userId, username: 'user' + userId, globalName: 'User ' + userId, bot: false },
    guildId,
    channelId,
    message: { id: messageId },
    replied: false,
    deferred: false,
  };
}

function button({ customId, userId, channelId, messageId } = {}) {
  return { ...baseInteraction({ userId, channelId, messageId }), customId, isButton: () => true };
}

function select({ customId, values, userId, channelId, messageId } = {}) {
  return { ...baseInteraction({ userId, channelId, messageId }), customId, values, isStringSelectMenu: () => true };
}

function modal({ customId, value, userId, channelId, messageId } = {}) {
  return {
    ...baseInteraction({ userId, channelId, messageId }),
    customId,
    fields: { getTextInputValue: field => (field === 'move' ? value : null) },
    isModalSubmit: () => true,
  };
}

function chatInput({ subcommand, options = {}, userId, channelId, guildId } = {}) {
  return {
    ...baseInteraction({ userId, channelId, guildId }),
    commandName: 'chess',
    options: {
      getSubcommand: () => subcommand,
      getUser: name => options[name] || null,
      getMember: name => (options.members && options.members[name]) || null,
      getString: name => options[name] || null,
    },
    isChatInputCommand: () => true,
  };
}

function payloadOf(interaction, name = 'reply') {
  const found = interaction.calls.filter(call => call.name === name);
  return found.length ? found[found.length - 1].payload : null;
}

function customIds(payload) {
  const rows = payload?.components || [];
  return rows.flatMap(row => (row.toJSON ? row.toJSON().components : row.components || []).map(component => component.custom_id));
}

module.exports = {
  recorder,
  baseInteraction,
  button,
  select,
  modal,
  chatInput,
  payloadOf,
  customIds,
};
