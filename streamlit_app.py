"""URBANLANDER Streamlit enquiry frontend."""

import os

import requests
import streamlit as st


st.set_page_config(page_title="URBANLANDER | Loan Enquiry", page_icon="🏠", layout="centered")
st.title("URBANLANDER")
st.caption("Share your requirement and our loan advisor will contact you shortly.")

api_base_url = st.secrets.get("API_BASE_URL", os.getenv("API_BASE_URL", "")).rstrip("/")
if not api_base_url:
    st.error("Set API_BASE_URL in Streamlit secrets before using this form.")
    st.stop()

with st.form("enquiry_form", clear_on_submit=True):
    name = st.text_input("Full name *")
    phone = st.text_input("Phone number *")
    email = st.text_input("Email address")
    loan_type = st.selectbox("Loan type", ["Home Loan", "Personal Loan", "Business Loan", "Loan Against Property", "Other"])
    amount = st.text_input("Required loan amount")
    message = st.text_area("How can we help?")
    submitted = st.form_submit_button("Submit enquiry", type="primary")

if submitted:
    if not name.strip() or not phone.strip():
        st.error("Please enter your full name and phone number.")
    else:
        payload = {
            "name": name.strip(), "phone": phone.strip(), "email": email.strip(),
            "loanType": loan_type, "amount": amount.strip(), "message": message.strip(),
        }
        try:
            response = requests.post(f"{api_base_url}/api/enquiry", json=payload, timeout=30)
            result = response.json()
            if response.ok and result.get("success"):
                st.success("Enquiry submitted successfully. We will contact you shortly.")
            else:
                st.error(result.get("message", "Unable to submit your enquiry."))
        except (requests.RequestException, ValueError):
            st.error("Unable to reach the enquiry server. Please try again shortly.")
