// Background script for AskNav extension
chrome.runtime.onInstalled.addListener(() => {
  console.log('AskNav extension installed');
});

// Extension popup will handle UI, no need for tab creation

// Listen for messages from content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {
    case 'GET_TAB_ID':
      // Return the sender's tab ID
      if (sender.tab && sender.tab.id) {
        sendResponse({ tabId: sender.tab.id });
      } else {
        sendResponse({ tabId: null });
      }
      break;
      
    case 'STORE_USER_MESSAGES':
      // Use sender's tab ID if not provided
      const tabId = message.tabId || (sender.tab && sender.tab.id) || Date.now().toString();
      
      // Store user messages in chrome storage
      chrome.storage.local.set({
        [`messages_${tabId}`]: message.messages,
        [`url_${tabId}`]: message.url,
        [`timestamp_${tabId}`]: Date.now(),
        [`title_${tabId}`]: message.conversationTitle || 'New Conversation'
      });
      
      // Broadcast to popup if open (for real-time updates)
      chrome.runtime.sendMessage({
        type: 'MESSAGES_UPDATED',
        tabId: tabId,
        messages: message.messages,
        url: message.url,
        timestamp: Date.now(),
        conversationChanged: message.conversationChanged
      }).catch(() => {
        // Popup not open, ignore error
      });
      break;
      
    case 'CLEANUP_OLD_CONVERSATION':
      // Clean up old conversation data when switching conversations
      const oldTabId = message.oldTabId;
      if (oldTabId) {
        chrome.storage.local.remove([
          `messages_${oldTabId}`,
          `url_${oldTabId}`,
          `timestamp_${oldTabId}`
        ]);
      }
      break;
      
    case 'GET_ALL_MESSAGES':
      // Get all stored messages
      chrome.storage.local.get(null, (data) => {
        const allMessages = {};
        Object.keys(data).forEach(key => {
          if (key.startsWith('messages_')) {
            const tabId = key.replace('messages_', '');
            allMessages[tabId] = {
              messages: data[key],
              url: data[`url_${tabId}`],
              timestamp: data[`timestamp_${tabId}`],
              title: data[`title_${tabId}`] || 'New Conversation'
            };
          }
        });
        sendResponse(allMessages);
      });
      return true; // Keep message channel open for async response
      
    case 'NAVIGATE_TO_MESSAGE':
      // Since we now use conversation IDs instead of tab IDs, find the ChatGPT tab
      chrome.tabs.query({
        url: ["https://chat.openai.com/*", "https://chatgpt.com/*"]
      }, (tabs) => {
        if (tabs.length > 0) {
          // Check if any tab matches the conversation
          let targetTab = null;
          const conversationId = message.tabId.replace('conv_', '');
          
          // Look for a tab with matching conversation ID in URL
          for (let tab of tabs) {
            if (tab.url.includes(`/c/${conversationId}`)) {
              targetTab = tab;
              break;
            }
          }
          
          // If no specific conversation found, use the first ChatGPT tab
          if (!targetTab) {
            targetTab = tabs[0];
          }
          
          // Switch to the target tab and scroll
          chrome.tabs.update(targetTab.id, {active: true}, () => {
            // Function to try sending scroll message with retry logic
            const sendScrollMessage = (attempts = 0) => {
              chrome.tabs.sendMessage(targetTab.id, {
                type: 'SCROLL_TO_MESSAGE',
                messageId: message.messageId
              }, (response) => {
                if (chrome.runtime.lastError) {
                  // If content script not ready, retry up to 3 times
                  if (attempts < 3) {
                    setTimeout(() => sendScrollMessage(attempts + 1), 1000);
                  } else {
                    // Inject content script if it's missing
                    chrome.scripting.executeScript({
                      target: { tabId: targetTab.id },
                      files: ['scripts/content.js']
                    }, () => {
                      if (!chrome.runtime.lastError) {
                        // Try one more time after injecting
                        setTimeout(() => sendScrollMessage(99), 1000);
                      }
                    });
                  }
                }
              });
            };
            
            // Start with a delay to ensure tab is active
            setTimeout(() => sendScrollMessage(), 500);
          });
        } else {
          // No ChatGPT tabs open, create one
          const conversationId = message.tabId.replace('conv_', '');
          const url = conversationId.length > 10 ? 
            `https://chatgpt.com/c/${conversationId}` : 
            'https://chatgpt.com';
          
          chrome.tabs.create({
            url: url,
            active: true
          }, (newTab) => {
            // Wait longer for new tab to load completely
            const waitForTabLoad = (attempts = 0) => {
              chrome.tabs.get(newTab.id, (tab) => {
                if (tab.status === 'complete') {
                  // Tab loaded, wait a bit more for content script to initialize
                  setTimeout(() => {
                    chrome.tabs.sendMessage(newTab.id, {
                      type: 'SCROLL_TO_MESSAGE',
                      messageId: message.messageId
                    }, (response) => {
                      if (chrome.runtime.lastError && attempts < 5) {
                        // Retry if content script not ready
                        setTimeout(() => waitForTabLoad(attempts + 1), 1000);
                      }
                    });
                  }, 2000);
                } else if (attempts < 10) {
                  // Tab still loading, wait and retry
                  setTimeout(() => waitForTabLoad(attempts + 1), 1000);
                }
              });
            };
            
            waitForTabLoad();
          });
        }
      });
      break;
  }
});

// Clean up storage when tabs are manually closed
// Keep data longer to handle browser restarts and system tab management
chrome.tabs.onRemoved.addListener((tabId, removeInfo) => {
  // Only clean up if user manually closed the tab, not due to browser restart
  if (removeInfo.isWindowClosing === false) {
    // Add a delay to prevent accidental cleanup
    setTimeout(() => {
      chrome.storage.local.remove([
        `messages_${tabId}`, 
        `url_${tabId}`, 
        `timestamp_${tabId}`
      ]);
    }, 5000); // 5 second delay
  }
});