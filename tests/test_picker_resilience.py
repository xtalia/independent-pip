"""Picker lifecycle regressions with real Chrome renderers and service workers."""
import json
import subprocess
import unittest
import test_extension as base
import test_v13
from test_extension import evaluate, wait_for, rpc, fetch, PORT, ROOT


class PickerResilienceTests(test_v13.V13GrantedTests):
    def worker_version(self, worker):
        payload = {'ws': self.page['webSocketDebuggerUrl'], 'collectEvents': True, 'commands': [
            {'method': 'ServiceWorker.enable'},
            {'method': 'Runtime.evaluate', 'params': {'expression': 'new Promise(resolve => setTimeout(resolve, 100))', 'awaitPromise': True}},
        ]}
        run = subprocess.run(['node', str(ROOT / 'tools/cdp.mjs')], input=json.dumps(payload), capture_output=True, text=True, encoding='utf-8', timeout=30, check=True)
        versions = [v for event in json.loads(run.stdout)['events'] if event.get('method') == 'ServiceWorker.workerVersionUpdated'
                    for v in event['params']['versions'] if v.get('scriptURL') == worker['url']]
        self.assertTrue(versions)
        return versions[-1]['versionId']

    def stop_worker(self, version_id):
        stopped = rpc(self.page['webSocketDebuggerUrl'], [
            {'method': 'ServiceWorker.enable'},
            {'method': 'ServiceWorker.stopWorker', 'params': {'versionId': version_id}},
        ])[-1]
        self.assertTrue(stopped['ok'], stopped)

    def test_first_click_after_worker_restart_obeys_toolbar_preference(self):
        worker = self.worker()
        saved = evaluate(worker, 'chrome.storage.local.get("pipSettings")')
        try:
            for direct in (True, False):
                with self.subTest(direct=direct):
                    worker = self.worker()
                    evaluate(worker, f'chrome.storage.local.set({{pipSettings:{{directToolbar:{json.dumps(direct)}}}}})')
                    self.stop_worker(self.worker_version(worker))
                    self.assertFalse(any(t['id'] == worker['id'] for t in fetch(f'http://127.0.0.1:{PORT}/json/list')))
                    self.activate()
                    if direct:
                        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2')
                        evaluate(self.page, 'documentPictureInPicture.window.close()')
                    else:
                        picker = self.picker()
                        self.assertRegex(picker['url'], r'/picker\.html\?source=\d+&popup=1$')
                        self.assertFalse(evaluate(self.page, 'Boolean(documentPictureInPicture.window)'))
        finally:
            evaluate(self.worker(), f'chrome.storage.local.set({json.dumps(saved)})' if saved
                     else 'chrome.storage.local.remove("pipSettings")')

    def test_frozen_tab_does_not_block_healthy_video_results(self):
        remote = self.other_video('frozen-renderer')
        result = rpc(remote['webSocketDebuggerUrl'], [{'method': 'Page.setWebLifecycleState', 'params': {'state': 'frozen'}}])[0]
        self.assertTrue(result['ok'], result)
        try:
            evaluate(self.page, 'originalNode.pause()')
            self.activate()
            picker = self.picker()
            self.assertGreaterEqual(evaluate(picker, 'document.querySelectorAll(".video").length'), 1)
            self.assertNotIn('message channel closed', evaluate(picker, 'document.querySelector("#status").textContent'))
        finally:
            rpc(remote['webSocketDebuggerUrl'], [{'method': 'Page.setWebLifecycleState', 'params': {'state': 'active'}}])

    def test_worker_restart_during_list_recovers_without_raw_channel_error(self):
        remote = self.other_video('frozen-worker-restart')
        rpc(remote['webSocketDebuggerUrl'], [{'method': 'Page.setWebLifecycleState', 'params': {'state': 'frozen'}}])
        try:
            evaluate(self.page, 'originalNode.pause()')
            self.activate()
            picker = self.picker()
            worker = self.worker()
            version_id = self.worker_version(worker)
            tab_id = evaluate(worker, 'chrome.tabs.query({url:"http://127.0.0.1:8766/"}).then(tabs => tabs[0].id)')
            evaluate(worker, f'''chrome.storage.session.set({{toolbarPopupTab:{tab_id}}}).then(() =>
              chrome.action.setPopup({{tabId:{tab_id},popup:"picker.html?source={tab_id}&popup=1"}}))''')
            self.click(picker, '#refresh')
            wait_for(picker, 'document.body.dataset.ready === "false"')
            self.stop_worker(version_id)
            wait_for(picker, 'document.body.dataset.ready === "true"')
            wait_for(self.worker(), f'chrome.action.getPopup({{tabId:{tab_id}}}).then(url => url === "")')
            status = evaluate(picker, 'document.querySelector("#status").textContent')
            self.assertNotIn('message channel closed', status)
            self.assertIn('Список частичный', status)
            self.assertTrue(evaluate(picker, 'Boolean(document.querySelector("#videos section:first-child .video"))'))
        finally:
            rpc(remote['webSocketDebuggerUrl'], [{'method': 'Page.setWebLifecycleState', 'params': {'state': 'active'}}])


for name in dir(test_v13.V13GrantedTests):
    if name.startswith('test_'):
        setattr(PickerResilienceTests, name, None)


if __name__ == '__main__':
    unittest.main(verbosity=2)
