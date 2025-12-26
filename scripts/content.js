// Content script for the AskNav Extension
class AskNavContentScript {
  constructor() {
    // Check if extension context is valid before initializing
    if (!this.isExtensionContextValid()) {
      return;
    }

    this.userMessages = {};
    this.observer = null;
    this.tabId = null;
    this.init();
  }

  isExtensionContextValid() {
    try {
      return !!(chrome && chrome.runtime && chrome.runtime.getManifest);
    } catch (error) {
      return false;
    }
  }

  init() {
    // Get current tab ID
    this.getTabId();
    
    // Inject the network interceptor script
    this.injectScript();
    
    // Listen for ChatGPT messages updates
    this.setupMessageListener();

    // Listen for messages from background script
    try {
      chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        this.handleMessage(message, sender, sendResponse);
      });
    } catch (error) {
      // Handle context invalidation
    }

    // Monitor for message updates
    this.startMonitoring();
  }

  getTabId() {
    // Get current tab ID for message tracking
    if (chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({type: 'GET_TAB_ID'}, (response) => {
        if (response && response.tabId) {
          this.tabId = response.tabId;
        } else {
          // Fallback - use current timestamp as tab ID
          this.tabId = Date.now().toString();
        }
      });
    }
  }

  injectScript() {
    try {
      // Inject the message extraction script
      const script = document.createElement('script');
      script.src = chrome.runtime.getURL('scripts/injected.js');
      script.onload = () => script.remove();
      script.onerror = () => script.remove();
      (document.head || document.documentElement).appendChild(script);
    } catch (error) {
      console.log('Error injecting script:', error);
    }
  }

  setupMessageListener() {
    // Listen for custom events from injected script
    document.addEventListener('chatgpt-messages-updated', (event) => {
      this.processMessagesUpdate(event.detail);
    });
  }

  processMessagesUpdate(detail) {
    // Process the messages from the injected script
    try {
      const messages = detail.messages || {};
      const conversationChanged = detail.conversationChanged || false;
      const conversationId = detail.conversationId;
      const conversationTitle = detail.conversationTitle || 'New Conversation';
      
      // Generate a more meaningful tab ID based on conversation
      const meaningfulTabId = conversationId ? `conv_${conversationId}` : (this.tabId || Date.now().toString());
      
      // If conversation changed, clean up old conversation data
      if (conversationChanged && this.lastConversationId && this.lastConversationId !== meaningfulTabId) {
        this.sendMessageSafely({
          type: 'CLEANUP_OLD_CONVERSATION',
          oldTabId: this.lastConversationId
        });
      }
      
      this.lastConversationId = meaningfulTabId;
      
      // Always update if conversation changed, or if messages changed
      if (conversationChanged || 
          Object.keys(messages).length > 0 && 
          JSON.stringify(messages) !== JSON.stringify(this.userMessages)) {
        
        this.userMessages = messages;
        
        // Send to background script for storage
        this.sendMessageSafely({
          type: 'STORE_USER_MESSAGES',
          messages: this.userMessages,
          tabId: meaningfulTabId,
          url: window.location.href,
          conversationId: conversationId,
          conversationTitle: conversationTitle,
          conversationChanged: conversationChanged
        });
      }
    } catch (error) {
      console.log('Error processing messages update:', error);
    }
  }

  startMonitoring() {
    // Periodic check for message updates
    setInterval(() => {
      if (window.__CHATGPT_MONITOR_CONFIG && 
          typeof window.__CHATGPT_MONITOR_CONFIG.filterUserMessages === 'function') {
        this.processMessagesUpdate();
      }
    }, 2000); // Check every 2 seconds
  }

  handleMessage(message, sender, sendResponse) {
    switch (message.type) {
      case 'SCROLL_TO_MESSAGE':
        const success = this.scrollToMessage(message.messageId);
        sendResponse({ success: success, messageId: message.messageId });
        break;
        
      case 'GET_CURRENT_MESSAGES':
        sendResponse({ messages: this.userMessages });
        break;
    }
    
    // Return true to indicate we will send a response asynchronously
    return true;
  }

  scrollToMessage(messageId) {
    // First try using the injected script's scroll function
    if (window.__CHATGPT_MONITOR_CONFIG && 
        typeof window.__CHATGPT_MONITOR_CONFIG.scrollToMessage === 'function') {
      const success = window.__CHATGPT_MONITOR_CONFIG.scrollToMessage(messageId);
      if (success) {
        return true;
      }
    }
    
    // Fallback scroll method
    const targetElement = document.querySelector(`[data-message-id="${messageId}"]`);
    if (targetElement) {
      targetElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
      
      // Highlight the message briefly
      targetElement.style.backgroundColor = 'rgba(96, 165, 250, 0.2)';
      targetElement.style.border = '2px solid #60a5fa';
      targetElement.style.borderRadius = '8px';
      targetElement.style.transition = 'all 0.3s ease';
      
      setTimeout(() => {
        targetElement.style.backgroundColor = '';
        targetElement.style.border = '';
        targetElement.style.borderRadius = '';
      }, 3000);
      
      return true;
    }
    
    // If direct selector doesn't work, try to find by text content
    const allUserMessages = document.querySelectorAll('[data-message-author-role="user"]');
    for (let element of allUserMessages) {
      const existingId = element.getAttribute('data-message-id');
      if (existingId === messageId) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        
        // Highlight the message
        element.style.backgroundColor = 'rgba(96, 165, 250, 0.2)';
        element.style.border = '2px solid #60a5fa';
        element.style.borderRadius = '8px';
        element.style.transition = 'all 0.3s ease';
        
        setTimeout(() => {
          element.style.backgroundColor = '';
          element.style.border = '';
          element.style.borderRadius = '';
        }, 3000);
        
        return true;
      }
    }
    
    return false; // Message not found
  }

  // Safe message sending with context validation
  sendMessageSafely(message, callback = null) {
    try {
      // Check if extension context is still valid
      if (!chrome.runtime || !chrome.runtime.sendMessage) {
        return;
      }

      chrome.runtime.sendMessage(message, (response) => {
        // Check for runtime errors
        if (chrome.runtime.lastError) {
          // Handle errors silently
          return;
        }
        
        if (callback) {
          callback(response);
        }
      });
    } catch (error) {
      // Handle context invalidation
    }
  }

  cleanup() {
    if (this.observer) {
      this.observer.disconnect();
    }
  }
}

// Initialize content script (only if not already initialized)
if (!window.askNavContentScript) {
  window.askNavContentScript = new AskNavContentScript();
}

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
  if (window.askNavContentScript) {
    window.askNavContentScript.cleanup();
  }
});