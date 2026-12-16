<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron">
  <include href="not-supplied.sch"/>
  <pattern>
    <rule context="book">
      <assert test="chapter">A book needs chapters.</assert>
    </rule>
  </pattern>
</schema>
